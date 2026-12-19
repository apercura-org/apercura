# Open data import

`packages/etl` builds the public directory from open data: France (this page,
first), Austria ([below](#austria)), the United Kingdom
([below](#united-kingdom)), Czechia ([below](#czechia)), Spain
([below](#spain)), Italy ([below](#italy)), Germany ([below](#germany)),
Switzerland ([below](#switzerland)), Estonia ([below](#estonia)), Poland ([below](#poland)), Norway ([below](#norway)), Ireland ([below](#ireland)), Lithuania
([below](#lithuania)), Slovenia ([below](#slovenia)), Cyprus ([below](#cyprus)), Latvia ([below](#latvia)) and Croatia ([below](#croatia)), and, every hour, the pharmacies on duty of the markets that publish a rota ([below](#on-duty-pharmacies-every-market)). It is a Bun CLI that runs as a
scheduled task next to the app, with its own database role that cannot reach
patient data. Each market's import writes the shared `directory` schema with
its own `country` and never reads or writes another market's rows.

```sh
bun run etl:places                        # once, then yearly
bun run etl:fr                            # weekly (all of France)
bun run etl:fr --department 75            # one department
bun run etl:fr --dry-run                  # everything, then roll back
bun run etl:fr --approve=<run_id>         # accept what a blocked run reported
```

`bun packages/etl/src/cli.ts --help` lists every flag and environment variable.

## Sources

All sources are published under the Licence Ouverte 2.0.

| Source                                          | URL                                                                                               | Use                                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Annuaire Santé `Personne_activite`              | `https://www.data.gouv.fr/api/1/datasets/r/fffda7e9-0ea2-4c35-bba0-4496f3af935d`                  | practitioners, activities, structures                                                    |
| Annuaire Santé `SavoirFaire`                    | `https://www.data.gouv.fr/api/1/datasets/r/fb55f15f-bd61-4402-b551-51ef387f2fab`                  | specialties, competences, capacities                                                     |
| Annuaire Santé `Dipl_AutExerc`                  | `https://www.data.gouv.fr/api/1/datasets/r/41ae70ac-90c8-4c4e-8644-4ef1b100f045`                  | diplomas, authorizations                                                                 |
| FINESS+ Structures                              | latest daily `json.gz` resource of `https://www.data.gouv.fr/api/1/datasets/finess-structures-1/` | establishment names, categories, WGS84 coordinates; the establishments' own pages (#323) |
| Annuaire santé Ameli                            | `https://www.data.gouv.fr/api/1/datasets/r/432983b9-2e6f-473a-b35a-20403c300a5f`                  | billing sector, OPTAM, Carte Vitale, phone backup, practice address backup (#370)        |
| Annuaire santé Ameli, centres de santé          | `https://www.data.gouv.fr/api/1/datasets/r/767470ac-dcf9-4110-97b6-cb2be3b59ba2`                  | a health centre's phone and the care it offers (#323)                                    |
| Communes, arrondissements, departments, regions | `https://geo.api.gouv.fr`                                                                         | `directory.places`                                                                       |
| INSEE commune correspondence 2003–2026          | [Table de passage](https://www.insee.fr/fr/information/7671867), published 19 March 2026          | Unique historical commune code successors (Source: Insee, Code officiel géographique)    |
| Géoplateforme geocoder                          | `POST https://data.geopf.fr/geocodage/search/csv`                                                 | site coordinates, during the import only                                                 |

The URLs can be overridden with `ETL_ANS_URLS`, `ETL_AMELI_URL`, `ETL_AMELI_CDS_URL`,
`ETL_FINESS_DATASET_URL`, `ETL_GEO_API_URL` and `ETL_GEOCODER_URL`.

## Pipeline

1. **Download**, streaming, with `Accept-Encoding: gzip`, into a temporary
   directory (`ETL_WORK_DIR`). Size, sha256 and `Last-Modified` of every file
   are stored in `etl_runs.files`. When every file has the same sha256 as the
   last successful run with the same scope, the run stops (`skipped`); use
   `--force` to import anyway. A missing FINESS+ or Ameli file only skips that
   enrichment.
2. **File guards** on the three ANS files: final newline (truncation), strict
   UTF-8, size within ±10% of the last success.
3. **Parse** with `node:readline`, split on `|` (no quoting in these files) and
   map columns **by header name**: a missing expected column fails the run.
   Each in-scope line is validated (Zod: RPPS type and Luhn check, name,
   profession) and normalized (name casing with particles, E.164 phones,
   address line, practice kind from `@apercura/core/taxonomy`). Malformed lines
   go to `stg_quarantine` (count and samples in `etl_runs.stats.quarantine`);
   more than 0.1% fails the run. Unknown taxonomy codes are reported in
   `stats.taxonomy`, with the lines skipped by the scope (see
   [Professions](#professions)). The lines of a suppressed RPPS (GDPR
   objection, see [Removed practitioners](#removed-practitioners)) are dropped
   here, before staging or quarantine, and counted in
   `stats.suppressedLines` (per country and file).
4. **COPY** into the staging tables (`directory.stg_*`, ordinary tables
   truncated at each run), then `ANALYZE`.
5. **Staging guards**: rows within ±3% and distinct RPPS per profession within
   ±2% of the last success with the same profession list (the dropped lines of
   suppressed RPPS count, so a suppression never looks like a shrinking file), at least 98% of rows
   with a structure resolving to a commune, Luhn check of every staged RPPS (in
   SQL, as a second line of defense).
6. **Merge**, set-based, in **one transaction** so that the circuit breakers
   can roll everything back:
   - places of structures: published commune code, then the commune that
     absorbed a former commune (a commune déléguée or associée, read on every
     run from geo.api's `/communes_associees_deleguees`, or
     `communes-deleguees.json` in `--source-dir`; optional), then unique historical
     codes from the pinned INSEE correspondence, corroborated by the postcode when
     present, then the
     arrondissement of a whole Paris/Lyon/Marseille code by postcode, then the
     only commune of the postcode. The registry keeps former codes for years
     after a merger (Seynod, Pringy and Annecy-le-Vieux in Annecy), and their
     postcode is often shared, so without that step their doctors had no
     public page (#261). The department is always read from `places`;
   - `sites` keyed by the ANS structure id, `practitioners` by RPPS (slug
     `{prenom-nom}-{rpps}` set once at creation), `activities` by a hash of
     (RPPS, structure, mode, role, sector, genre), qualifications replaced per
     practitioner when their hash changes. Every upsert is guarded by a row hash,
     so a rerun over the same files writes nothing;
   - absences: a practitioner missing from the file gets `missing_runs + 1`;
     after **two consecutive** runs an unclaimed one is `removed` (claimed ones
     are counted in `stats.absences.claimedNeedingReview` for an admin);
   - suppressions (GDPR objections): their lines never reach staging; a safety
     net deletes what is still stored about a suppressed RPPS (a suppression
     added by hand, or confirmed while the run loaded) and never counts against
     the circuit breakers; a row whose suppression was withdrawn is active
     again;
   - FINESS+ enrichment of sites with a FINESS number (open establishments
     only): official name, category, coordinates (`geo_source = finess`);
   - FINESS+ establishments (#323): every open establishment of the kinds a
     patient visits or contacts gets a page of its own (see
     [FINESS establishments](#finess-establishments-323));
   - practice addresses from Ameli (#370): a practitioner the registry places
     nowhere, whom Ameli lists at a practice without any doubt, gets that
     address as a place of practice (see
     [Addresses from Ameli](#addresses-from-ameli-370));
   - site names: accented letters the registry printed as capitals inside a
     word ("HElEne") regain their accents from the staged names and communes;
     then a word written without accents that is, accent-insensitively, a first
     or last name of a practitioner of that same structure takes that name's
     accents ("Cabinet du Dr Helene Aelion" for Hélène Aelion). A word two of
     these names spell differently is left as it is;
   - geocoding of sites without coordinates (the registry's, and the practice
     addresses from Ameli): `geocode_cache` first, then the
     Géoplateforme CSV endpoint in chunks of 50,000 lines (results are cached
     on a separate connection, so they survive a rollback). A result is kept
     when its score is ≥ 0.6 and it lands in the site's commune (or one of its
     arrondissements); otherwise the commune centroid is used with
     `geo_precision = city`. Dry runs and `--offline` runs use the cache and
     centroids only;
   - street names: the cache also keeps the BAN label of each result and its
     parts (`result_label`, `result_housenumber`, `result_name`,
     `result_street`, `result_postcode`, `result_city`). For every registry
     site whose match scores ≥ 0.8 in the site's own commune code, the label is
     stored in `sites.geo_label` and, when the BAN street is the registry's
     street (same words once accents, case, hyphens and common abbreviations
     are ignored), `sites.geo_address_line` gets the registry's number with the
     BAN's street name ("34 Avenue du Général Sarrail"). Pages print
     `geo_address_line` when set, else `address_line`, which always stays the
     registry text. Cache rows from before these columns
     (`with_labels = false`) are geocoded again once by the next online run;
     offline runs leave labels as they are;
   - planner statistics: autovacuum cannot see rows of a transaction still
     open, so on a fresh database the directory tables would have none. The
     run `ANALYZE`s the tables it wrote (which samples its own rows) after
     geocoding, again after the derived fields and Ameli matching, and the
     read models before the circuit breakers. The queries after the merge are
     joins and anti-joins, without a subquery per practitioner;
   - primary activity and place, switchboard phones (a number shared by 10+
     practitioners), orphan sites, `indexable`;
   - Ameli strict matching (below);
   - read models: `practitioner_pages`, `landing_pages`, `search_docs` are
     rebuilt by SQL functions that only write rows whose `content_hash`
     changed, and enqueue the matching cache tags in `invalidation_outbox`.
7. **Circuit breakers**, before `COMMIT`: if more than 1% of indexable pages
   would be unpublished or more than 10% of pages would change, the transaction
   is rolled back and the run is `blocked`, with the counts and a few example
   slugs in `etl_runs.guards` / `stats.blockedExamples`. After review, rerun with
   `--approve=<run_id>`: it is accepted only if the files have exactly the same
   sha256 as the blocked run. `--approve` also overrides the volume guards
   (size, rows, RPPS, communes), never the integrity ones (truncation, UTF-8,
   quarantine, Luhn).
8. **Revalidation**, after `COMMIT`: a successful import or skipped check records its
   completion date and queues the `registry` cache tag in one transaction, before
   the outbox is sent. This also refreshes the dates on homes and data pages
   when no directory facts changed; a date-only invalidation neither expires the
   sitemaps nor restarts the cache warm-up. The outbox is sent to
   `POST {APP_URL}/api/revalidate` (HMAC-SHA256 over `{timestamp}.{body}` with
   `REVALIDATE_SECRET`, headers `x-apercura-timestamp` and
   `x-apercura-signature`, at most 100 tags per request, retried with backoff).
   Tags are deleted once acknowledged; if the app is unreachable they stay for
   the next run (`bun packages/etl/src/cli.ts etl:outbox` drains them on its
   own). Above 20,000 tags, coarse tags (`practitioner:*`, `listing:*`,
   `site:*`, `place:*`) are sent instead: page queries must tag themselves with
   both the precise and the coarse tag. With any change the drain also sends
   `sitemap` (queued with the others, so it waits with them when the app is
   unreachable), which the app expires at once: the sitemaps list the new pages
   on the next request ([public-site.md](./public-site.md#revalidation-after-an-import)).
   It also derives, from the precise tags queued, the tags of the views that sum
   up a market or a place, which no precise tag reaches (#275): `market:<cc>`
   (lowercase) for each market a queued listing page, place, site or
   practitioner belongs to (the home's figures, the directory index), and
   `hub:<place id>` for each place whose listing pages changed, each changed
   place and its department (the place hubs). Every producer is covered, the
   places imports included; `etl:outbox --markets nl,be` queues a market's tag
   by hand.

A session advisory lock prevents two imports from running at the same time.
Every run, whatever its outcome, is recorded in `directory.etl_runs` (status
`succeeded`, `failed`, `blocked`, `skipped` or `dry_run`, stats per step,
durations, peak RSS).

### Professions

`ETL_PROFESSIONS` (or `--professions`) lists the TRE_G15 profession codes to
import; unset or empty, the default applies. The default, `FR_DEFAULT_PROFESSIONS`
in `@apercura/core/taxonomy`, is `10,40,50,60,70,71,72,73,80,82,91,92,93,94,95,96`:
physicians, dental surgeons, midwives, nurses; since #290 physiotherapists
(masseurs-kinésithérapeutes), chiropodists (pédicures-podologues), speech
therapists (orthophonistes) and orthoptists; and since the paramedical import
psychologists (`93`), osteopaths (`71`), psychotherapists (`72`), chiropractors
(`73`), occupational therapists (`94`, ergothérapeutes), dietitians (`95`),
psychomotor therapists (`96`) and foot orthotists (`82`, podo-orthésistes).
Every other registered profession is mapped (slug and labels) but opt-in; `99`
is never imported.

`ETL_PROFESSIONS=10,40,50,60` (the default before #290 that the environment
templates wrote out and deployments copied) and
`ETL_PROFESSIONS=10,40,50,60,70,80,91,92` (the default from #290 until the
paramedical import) read as the default too (`parseProfessionEnv`): such a
deployment imports the added professions without anyone editing its variables.
To import exactly an older list, pass the flag, which is taken as written:
`ETL_SCHEDULE_ARGS="--professions 10,40,50,60,70,80,91,92"`.

- **Every profession but physicians, dental surgeons and midwives is imported
  for its self-employed practice only** (nurses `60`, the #290 professions
  `70`, `80`, `91`, `92`, and all eight professions of the paramedical import): a `Personne_activite` line of theirs is kept
  only when its practice mode is `L` (libéral). Hospital, rehabilitation
  centre, care home or health center employees are left out (patients do not
  book them), so one without any self-employed activity is not imported at
  all, and one who also works at a hospital is listed at their own practice
  only. This is `liberalOnly` on the profession entry, checked by
  `activityInScope`. Physicians, dental surgeons and midwives keep every
  activity, salaried ones included.
- **`69` (infirmier psychiatrique) is not imported by default.** It is a
  retired code: the psychiatric nursing diploma was merged into the single
  nursing state diploma in 1992, so nurses are registered as `60`. An
  operator can still add it (`ETL_PROFESSIONS=10,40,50,60,69`); it then lists
  under its own slug, self-employed activities only.

**Why these professions, and not the others (#290).** Nothing recorded kept
physiotherapists out: they were mapped and opt-in from the first taxonomy
(`0aad63e8`), and the v1 scope ("doctors, dentists, midwives and self-employed
nurses first; every registered health profession next", [PRODUCT.md](../PRODUCT.md))
named them as the next step. The four added professions follow the nurses'
reasoning: health professions of the public health code (_auxiliaires
médicaux_, part IV, book III), seen directly by patients at a practice or at
home, contracted with the Assurance Maladie (Ameli lists them, codes `26` to
`29`, which the strict Ameli matching now reads), registered in the RPPS with
the same fields as nurses, and claimable the same ways (Pro Santé Connect and
the e-CPS cover them, and the registry's email and phone are theirs). Measured
in the extract of 29/11/2026, self-employed with a structure: 89,195
physiotherapists (Ameli lists 89,063), 14,253 chiropodists, 24,641 speech
therapists and 4,003 orthoptists.

**The paramedical import (owner decision of 2026-12-19).** Psychologists,
osteopaths, psychotherapists, chiropractors, occupational therapists,
dietitians, psychomotor therapists and foot orthotists are imported for their
self-employed activity only, like physiotherapists: their self-employed
practitioners are the directory's intended paying users, and patients book
them directly. Self-employed with a structure in the extract of 29/11/2026:

| Code | Profession                | Self-employed with a structure | How it is presented                                                                         |
| ---- | ------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------- |
| `93` | Psychologists             | 40,118                         | Protected title (law 85-772), with the notice below; no fees facts.                         |
| `71` | Osteopaths                | 34,116                         | Protected title (law 2002-303, art. 75), with the notice below; no fees facts.              |
| `72` | Psychotherapists          | 11,404                         | Protected title (law 2004-806, art. 52), with the notice below; no fees facts.              |
| `73` | Chiropractors             | 1,747                          | Protected title (law 2002-303, art. 75), with the notice below; no fees facts.              |
| `94` | Occupational therapists   | 4,368                          | Labelled as their profession; no fees facts.                                                |
| `95` | Dietitians                | 8,485                          | Labelled as their profession; no fees facts.                                                |
| `96` | Psychomotor therapists    | 7,577                          | Labelled as their profession; no fees facts.                                                |
| `82` | Foot orthotists           | not measured separately        | Labelled as their profession; no fees facts. Part of the 1,340 of codes `81` to `85` below. |

- **Protected titles (`protectedTitle` on the entry: `71`, `72`, `73`, `93`).**
  These titles are protected by law but are not health professions of the
  public health code. Their practitioner pages and listing pages carry a short
  factual notice (`Practitioner.protectedTitle`): a protected title, not a
  health profession, sessions not reimbursed by the Assurance Maladie (for
  psychologists: except within Mon soutien psy, without saying the practitioner
  takes part in it). Generic copy no longer calls every listed practitioner a
  health professional. Their place of practice is a schema.org `LocalBusiness`,
  never a medical type; the person stays a `Person`.
- **No agreement facts (`notContracted` on the entry: all eight).** No Ameli
  list matches them, so their pages print no sector, OPTAM or Carte Vitale facts
  and no Ameli notice: only the fees and payment methods the claimed
  practitioner writes. The listing pages drop the fees facts the same way.
- **Declared specialties.** A claimed psychologist or osteopath can pick
  specialties from a closed, translated list (`DECLARED_SPECIALTIES` in
  `@apercura/core/profile`), stored in `practitioner_profiles.expertises`:
  psychologists neuropsychology, clinical, child and adolescent, CBT,
  perinatal, work and organisational; osteopaths paediatric, sports, perinatal.
  No free text is accepted.
- **One profession per person.** A person registered under two professions is
  listed under one (`mergePractitioners`): a health profession always comes
  before a protected title (a physiotherapist who is also an osteopath stays a
  physiotherapist), then the lowest code. Such a person's page gains the
  activities of the other profession.

**First run with the new list.** The volume guards compare a run only with the
last success of the same profession list, so the first run recalibrates them:
it is not blocked by the volume it adds, and the next runs compare with it. The
circuit breakers count existing pages only. They are not measured yet for this
change: existing pages whose person also holds an added profession gain its
self-employed activities, which could trip the 10% breaker. A dry run on real
files measures it before the first scheduled run; a release task approving the
measured share is added only from that measurement.

The professions left out, and why:

| Code                                    | Profession                                            | Self-employed with a structure | Why not imported                                                                                                                                                                                                                       |
| --------------------------------------- | ----------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `21`                                    | Pharmacists                                           | 27,134                         | A pharmacy is a place, not a practitioner's practice: the pharmacies have pages of their own since #323 ([FINESS establishments](#finess-establishments-323)), as in the other markets.                                                |
| `26`, `28`, `81`, `83`–`85`             | Hearing aid specialists, opticians, orthotists…       | 2,256, 9,703, 1,340 (`81`–`85`, `82` included) | Shops and fitters of medical devices, listed as businesses by Ameli; out of the directory's scope.                                                                                                                                     |
| `31`, `32`, `35`–`39`, `41`, `86`, `98` | Assistants, technicians, social workers               | under 400 each                 | Salaried support roles patients do not book.                                                                                                                                                                                           |

`stats.taxonomy.outOfScopeLines` counts the skipped lines of mapped
professions outside the list (by code), and `stats.taxonomy.notLiberalLines`
the lines of the self-employed-only professions left out because they are not
self-employed.

**Changing the list.** The volume guards (file size, staging rows, RPPS per
profession) only compare a run with the last success of the **same**
profession list, so the first run with a new profession is not blocked by the
volume it adds; the next runs compare with it. The circuit breakers count
existing pages that would change or be unpublished, never new ones, so adding
a profession (over 100,000 self-employed nurses for France) passes them.
Removing one unpublishes its pages, which trips the 1% breaker unless it is a
small share: approve it with `--approve=<run_id>` once reviewed. A directory
that imported nurses before the self-employed-only rule loses their salaried
activities on the next run, which can also trip the breakers.

The first run with the #290 professions, measured in a dry run on the files of
1 December 2026 against an import of 30 November: 142,277 new pages (131,664
indexable: 393,979 → 525,643), none unpublished, and 108,609 of the 631,257
existing pages changed (17.2%), most of them for the Ameli phone they gain. That
trips the 10% breaker; release task `290-fr-reimport` approves it up to 35%.

### `--department`

The whole file is still parsed and staged (absence detection and the volume
guards need it), but only practitioners with at least one structure in the
department are merged, with all their activities. A practitioner is never
"missing" just because they are outside the department.

### Indexing rule

`indexable` = active, not suppressed, profession in the import scope, and at
least one activity of kind `office`, `health_center` or `hospital` at a site
attached to a commune: the registry's, or, for a practitioner it places nowhere,
the practice address Ameli gives ([below](#addresses-from-ameli-370)). People
without a fixed place keep a record (they can claim it from `/pro`) but no
public page.

### Coverage of doctors against DREES (#261)

The home page counts indexable practitioners, so it shows fewer doctors than
DREES, which counted 242,185 active doctors on 1 January 2026 (237,214 a year
earlier): every doctor with at least one current activity in France,
self-employed or salaried, locums included, at any age; without students,
interns, _docteurs juniors_, volunteers and the armed forces' health service
only ([field of the tables](https://drees.solidarites-sante.gouv.fr/sites/default/files/2025-07/Lisez-moi%20drees_demographie_des_professionnels_de_sant%C3%A9.pdf)).
Measured on the `Personne_activite` file of 29/11/2026, doctors only
(`--professions=10 --offline`, whole country):

| Doctors (`Code profession` 10)                                                                   | Count   |
| ------------------------------------------------------------------------------------------------ | ------- |
| Distinct RPPS in the file                                                                        | 401,742 |
| No activity line at all (retired or not practising): never counted by DREES                      | 164,272 |
| Civil doctors with a current activity or practice mode (about DREES's field)                     | 249,828 |
| of which a practice mode but no structure, role or sector (locums, salaried without a workplace) | 18,077  |
| of which activities, none open to patients at a placed site (below)                              | 19,919  |
| of which indexable                                                                               | 211,832 |
| Students and _docteurs juniors_ (category E) indexable, not counted by DREES                     | 3,734   |
| Armed forces doctors (category M) indexable                                                      | 726     |
| **Indexable doctors**                                                                            | 216,292 |

The activities closed to patients are those `practiceKindFor` classes as
`non_clinical`: occupational health (sector SA13, role FON-29), teleconsultation
companies (SA64), care homes for older or disabled people (SA17, SA16), the
armed forces' other structures (SA06), the health insurance's medical advisers
(SA24, FON-19), ministries, school medicine, public health, blood transfusion,
industry, and the self-employed SAMU regulators at a hospital (FON-32). No
specialty, sector, role or genre code of the file is unmapped, no line is
quarantined, and every RPPS gives one practitioner. Before #261, 237 doctors
whose only public place was filed under a former commune's code were left out
too (216,097 indexable); 42 remain, at the four merged communes geo.api does
not list as déléguées (Metz-Tessy, Olonne-sur-Mer, Saint-Géréon, Vallouise) or
with a postcode alone that several communes share.

Landing pages exist from 1 practitioner, are indexable from 3 and are only
deindexed below 2. Lyon and Marseille get a city page grouping their
arrondissements; the Paris city page is its department page.

### Historical commune correspondences (#405)

The annual [INSEE 2003–2026 correspondence table](https://www.insee.fr/fr/information/7671867)
([Open Licence 2.0 terms](https://www.insee.fr/fr/information/2008466?page=copyright.htm))
contains historical codes even after delegated commune status has ended.
Source: Insee, Code officiel géographique, 19 March 2026. The pinned snapshot
`packages/etl/src/sources/fr/cog-passage-2026.json` contains only geographic code
pairs, not practitioner records: 36,743 source rows, 1,839 unique non-self
successors. Conflicting and split mappings are omitted. The live commune and
arrondissement codes and geo.api's current delegated/associated mappings take
precedence; for the historical fallback the target must be a current commune
and a recorded postcode must agree. No postcode or personal address is inferred.

To review and refresh the snapshot for a later COG edition, download the official
archive, run `bun packages/etl/src/sources/fr/generate-cog-passage.ts <archive.zip> <year>`,
review the resulting map and update the source date on the data page in the same PR.
The versioned snapshot avoids losing placements when an external download fails.

On 6 December 2026 a nationwide baseline and dry run, as `apercura_etl` on the
same actual RPPS, FINESS, Ameli and geographic snapshots (offline, no external
geocoder), kept all eight configured professions: 281 historical site code
matches, 198 net additional resolved sites and 216 additional indexable
practitioner pages (527,606 → 527,822). 315 of 824,490 existing pages changed
(0.038%), none unpublished; neither circuit breaker needed an approval.
The staging guard counts the same valid commune codes and postcodes via distinct
sets instead of correlated scans; the old and new counts agreed on the real
physician staging snapshot. The release task uses the full default scope.

### Ameli strict matching

The Ameli file has no RPPS. Rows are grouped by normalized last name, first
name, commune (from the postcode, arrondissement first) and specialty code;
groups whose rows disagree on sector, OPTAM or Carte Vitale are dropped. A
group is stored on a practitioner only if it matches exactly one practitioner
(same normalized names, an active site in the same commune, a compatible
listing slug from `FR_AMELI_SPECIALTY_SLUGS`) and every group that practitioner
matches is unique to them and carries the same values. Ambiguous means nothing
is stored. Fields: `billing_sector` (`0` not contracted, `1`, `2` sector 1 with
permanent extra fees, `3` sector 2), `optam` (`optam`, `optam_aco`),
`carte_vitale`, `apcv`, `ameli_matched_at`.

Only physicians have sectors and OPTAM. For dental surgeons, midwives and
nurses, Ameli writes `1` as "Secteur 1 ou conventionné": pages print it as
"Conventionné" (`hasBillingSectors` in `@apercura/core/taxonomy`). Nurses
have one Ameli specialty code, `24`, compatible with every nurse listing slug
(and advanced practice nurses `86`); physiotherapists, chiropodists, speech
therapists and orthoptists have `26` to `29`. Rows of professions that are not
imported are dropped before staging.

**Phones (#290).** The registry publishes a phone for few practices of some
professions (a third of the dentists' sites, against two thirds in Ameli). For
a matched practitioner, each Ameli row of a group they matched carries a phone
(E.164, French numbers only) and a street line. The phone is stored on the
practitioner's registry activity (`activities.ameli_phone`) at a site of the
same commune whose street gives the same key as the row's
(`directory.street_match_key`: the house number and the significant words,
without street types, articles or repetition indices, from the registry's line
or the BAN's); an activity whose rows give different numbers gets none, and a
number no longer matched is cleared. A page, a listing row and a search result
show it only where the site has no registry phone; the page then names the
Ameli directory among its sources (`phoneSource: "ameli"` on the site of the
payload, migration 0045). It is never a claim's callback number: claims read
the registry's phone (`registryPhones`). `stats.ameli.phones` gives the
activities holding one and, per profession, the indexable practitioners with a
registry phone and those whose only phone is Ameli's.

Measured on the files of 1 December 2026 (dry run, 241,644 activities holding
an Ameli phone), the share of indexable practitioners whose page shows a phone:

| Profession               | Pages   | Registry phone | With Ameli's |
| ------------------------ | ------- | -------------- | ------------ |
| Physicians (`10`)        | 216,332 | 75.7%          | 85.9%        |
| Dental surgeons (`40`)   | 48,945  | 32.2%          | 67.5%        |
| Midwives (`50`)          | 25,455  | 77.3%          | 90.8%        |
| Nurses (`60`)            | 103,258 | 23.7%          | 69.7%        |
| Physiotherapists (`70`)  | 88,842  | 30.2%          | 68.7%        |
| Chiropodists (`80`)      | 14,179  | 52.5%          | 77.2%        |
| Speech therapists (`91`) | 24,633  | 2.8%           | 69.4%        |
| Orthoptists (`92`)       | 3,999   | 4.9%           | 62.1%        |

### Addresses from Ameli (#370)

Some practitioners Ameli lists at a practice have an RPPS record without any
structure, so the registry gives them no place and no page: Dr Yann Prigent, a
GP in Le Faouët (RPPS 10002659315), was one. #290 left their Ameli address
unused, the Ameli file having no RPPS and no other identifier shared with the
registry. The owner decided to publish them (#370), under a match strict enough
to never put a person at someone else's address, with the page saying where the
address comes from. `mergeAmeliPractices` (`packages/etl/src/merge-fr-ameli.ts`)
runs after the registry's merge and before geocoding.

**The match.** A practitioner's rows are the Ameli rows with their normalized
last and first names (`directory.match_key`) and a specialty compatible with
their listing (`FR_AMELI_SPECIALTY_SLUGS`). The address is kept only when
(`AMELI_PRACTICE_VERDICTS_QUERY`):

- the practitioner is active, of a profession imported, not suppressed, and has
  no live registry activity at a place (a place the owner added does not count);
- no other practitioner of the registry (placed or not, not removed) of the
  same names and profession could be one of those rows: none whose listing is
  compatible with the row's specialty, nor any without a listing. Dr Prigent
  gets Ameli's GP row although a biologist of the same names works in Brest:
  Ameli lists the biologist under his own specialty, at his laboratory;
- every Ameli row of those names in the profession is the practitioner's or
  could be such a namesake's: a row nobody else explains (the GP Ameli also
  lists as a cardiologist) leaves the person in doubt;
- the practitioner's rows are all placed in a commune (as the fee matching
  places them: arrondissement, only commune of the postcode, else the commune
  the city names), and all in the same one;
- a row gives a street line (else a lieu-dit), not a postal box, and is no
  on-call regulation: a row whose company, street, complement or lieu-dit
  names the PDSA, the SAMU, the centre 15 or a régulation is where patients
  call the 15, not where they go (the registry classes these activities as
  closed to patients too).

**What is written.** Each distinct street address of the practitioner's rows
(`directory.street_match_key`, else the whole line) is a site of source
`ameli` keyed by its commune code and that key, shared by everyone Ameli lists
there, with Ameli's street line as people read it (`104 Rue de Saint Fiacre`,
`stg_ameli.address_line`, migration 0056) and its complement. The
practitioner's activity there is an activity of source `ameli`, an office,
holding Ameli's phone for that address when its rows agree
(`activities.ameli_phone`: shown as Ameli's, never a claim's callback number).
Geocoding locates and labels these sites as the registry's; the Ameli fee
matching then finds the practitioner in Ameli's commune, so their page shows
their sector too. The read models need no change: the listings, the search and
the counts read every activity at a place in a commune, and the page reads its
activities' source. A practitioner who no longer matches (the registry places
them, a namesake registers, Ameli moves or drops them) loses the activity on the
next run, and the site goes with its last activity. A run without the Ameli
file, or of one department (whose scope only holds practitioners the registry
places there), leaves every Ameli address as it is.

**Pages, privacy, removal.** The page names the Ameli directory as the
address's source, the registry having none, and says the practitioner can
correct it by claiming the page or have the page removed
(`PractitionerPage.addressSource`); the data page (`DataPage.rules`,
`DataPage.correct`, the Ameli source's use) and the privacy policy
(`PrivacyPage.sections.practitioners`, `objection`) say so too, in the five
catalogs that carry France's texts. Correcting the address at the source means
updating it with the practitioner's health insurance fund, or declaring a place
of practice to their order, whose address then replaces Ameli's. A removal
request or a confirmed objection works as for any page (its suppression drops
the RPPS's lines before staging, so no Ameli address comes back).

**Measured** in a dry run as `apercura_etl` on the files of 3 December 2026
(Ameli's of 30 November), over an import of the same files by the code before
this change: 9,494 practitioners without a registry place whose names Ameli
carries in their profession; 4,121 published at 3,719 addresses (4,173
activities, 3,237 with Ameli's phone); left out, 3,275 for a namesake who could
be Ameli's row, 1,524 for a row of another specialty nobody explains, 353 for a
row placed in no commune, 170 for rows in several communes and 51 without a
street address (or only on-call regulation). Dr Prigent is published at 104 Rue
de Saint Fiacre, Le Faouët.

| Profession               | Published |
| ------------------------ | --------- |
| Physicians (`10`)        | 1,225     |
| Dental surgeons (`40`)   | 1,189     |
| Midwives (`50`)          | 50        |
| Nurses (`60`)            | 1,131     |
| Physiotherapists (`70`)  | 348       |
| Chiropodists (`80`)      | 60        |
| Speech therapists (`91`) | 76        |
| Orthoptists (`92`)       | 42        |

The circuit breakers pass: 4,122 of 824,496 existing pages change (0.50%: the
practitioners' pages, which become indexable), none is unpublished, every
indexable page is listed. Release
task `370-fr-reimport` runs `etl:fr --force` once after the deploy, without
approval.

Each run still counts the registry's gap (`stats.ameli.withoutStructure`:
active practitioners without any registry site whose names and a compatible
specialty match an Ameli row, and no other practitioner's), so it can be
reported to the ANS, whose register it is: 5,158 on the files of 3 December
2026, the eight professions together; `stats.ameliPractices` gives the verdicts
above.

### FINESS establishments (#323)

FINESS+ was read only to enrich the registry's sites, so an establishment had a page
(`/fr/etablissement/{slug}`) only where an indexable practitioner works. Since #323 every open
establishment of a kind a patient visits or contacts has a page of its own, listed by its kind
(`/fr/pharmacie/69-rhone/lyon`), found by name and counted in its places, whether or not a
practitioner of the registry works there.

**Model.** An establishment is a row of `directory.practitioners` under the scheme `FR-FINESS`
(the page's subject, as a pharmacy is in Denmark or Germany), keyed by its FINESS ET number, its
name (FINESS+'s long name, in the case of a street name) in `last_name`, its kind as its
profession (`FR_PHARMACY`…) and its kind's listing (`FR_ESTABLISHMENT_KINDS` in
`@apercura/core/taxonomy`). Its own place is a site of source `finess` keyed by the same number,
at FINESS+'s WGS84 point (`geo_source = finess`, else its commune's centroid), with FINESS+'s
street line (`ligneQuatre`, a postal box left out), placed in its commune as the registry's
structures are (its code, a former commune's, Paris/Lyon/Marseille by postcode, else the
postcode). It is indexable as a practitioner with a patient-facing place in a commune is, and
removed after two runs missing from the file (closed, or moved to a category left out). A run
without the FINESS+ file changes none. `--department` merges the establishments of the
department only.

**URLs.** A page that existed keeps its URL: the establishment's page takes the slug of the
registry's live site of the same number when there is one (it is the page already published),
else its FINESS name's (`establishmentSlug`). The registry's site keeps holding that slug, and
the establishment's own place holds it only when no registry site does; the page reads both
(`apps/web/src/server/queries/establishment.ts`), so the practitioners working there are listed
under the establishment's facts. The establishment's row is never a practitioner's page
(`/praticien/` needs an RPPS): it is listed in the sitemaps among the establishments
(`etablissements-{n}.xml`, chunked by site id), never among the practitioners.

**Kinds and FINESS categories** (nomenclature TRE_R66, version of 2 November 2026). Kept: the
places of care that receive the public. Counts: open establishments in the daily file of
2 December 2026.

| Kind (listing)                                              | Categories                                                                                                 | Open       | schema.org            |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------- | --------------------- |
| Pharmacie (`pharmacie`)                                     | 620 pharmacie d'officine, 629 mutualiste, 628 minière, 641 antenne d'officine                              | 19,928     | `Pharmacy`            |
| EHPAD (`ehpad`)                                             | 500                                                                                                        | 7,410      | `MedicalOrganization` |
| Laboratoire de biologie médicale (`laboratoire`)            | 611, 612 (without electronic billing), 610 (former category)                                               | 4,610      | `DiagnosticLab`       |
| Centre de santé (`centre-de-sante`)                         | 124, 439 (centre de santé polyvalent)                                                                      | 3,621      | `MedicalClinic`       |
| Maison de santé (`maison-de-sante`)                         | 603                                                                                                        | 3,273      | `MedicalClinic`       |
| CMP (`centre-medico-psychologique`)                         | 156                                                                                                        | 2,040      | `MedicalClinic`       |
| CMPP (`centre-medico-psycho-pedagogique`)                   | 189                                                                                                        | 501        | `MedicalClinic`       |
| Hôpital (`hopital`)                                         | 355 centre hospitalier, 101 CHR, 106 ex-hôpital local, 114 armed forces, 131 cancer centre (CLCC)          | 2,036      | `Hospital`            |
| Clinique (`clinique`)                                       | 365 pluridisciplinary, 128 surgical, 129 medical, 122 obstetric, 109 medical and rehabilitation care (SMR) | 1,372      | `Hospital`            |
| Hôpital ou clinique psychiatrique (`hopital-psychiatrique`) | 292 CHS, 161 maison de santé pour maladies mentales                                                        | 1,755      | `Hospital`            |
| Centre de dialyse (`centre-de-dialyse`)                     | 141, 146 (alternatives to in-centre dialysis)                                                              | 700        | `MedicalClinic`       |
| Centre de PMI (`centre-de-pmi`)                             | 223 PMI, 230 consultations de protection infantile                                                         | 1,916      | `MedicalClinic`       |
| Centre d'addictologie (`centre-d-addictologie`)             | 197 CSAPA, 178 CAARUD                                                                                      | 694        | `MedicalClinic`       |
| Centre de santé sexuelle (`centre-de-sante-sexuelle`)       | 228, 638 CeGIDD                                                                                            | 652        | `MedicalClinic`       |
| Soins non programmés (`soins-non-programmes`)               | 617 lieu de soins non programmés                                                                           | 413        | `MedicalClinic`       |
| **Total**                                                   |                                                                                                            | **50,921** |                       |

schema.org has no type for a nursing home: an EHPAD is a `MedicalOrganization`.

Left out, and why (open counts of the same file):

| Categories                                                                                                              | Open   | Why                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------- |
| The legal entities (`pmej`, never a page), 696, 697, 695 GCS, 699 entité ayant autorisation, 426 SIH                    | 1,366  | Legal or administrative entities, not places.                                                                          |
| 460 SAA, 354 SSIAD, 632 oxygen at home, 209 SAAS, 640 SAADF, 127 HAD, 422, 608 mobile teams and the other home services | 14,131 | Delivered at home or on the street, without public reception: a patient is referred, never walks in.                   |
| 604 CPTS, 463 CLIC, 606 DAC, 648, 607 GRADeS, 614 DSRC, 650                                                             | 1,404  | Coordination bodies of professionals, not places of care.                                                              |
| 202 résidences autonomie, 219, 259, 258, 214 CHRS, 462, 257, 443 CADA, 207, 165 ACT, 180 LHSS, 502, 501 EHPA…           | 11,017 | Housing and social care (older people without medical care, social housing, asylum seekers, shelters), not care.       |
| 183 IME, 182 SESSAD, 246 ESAT, 449, 446 SAVS, 382, 255 MAS, 448, 252, 445, 186 ITEP, 247, 190 CAMSP, 437 FAM…           | 14,147 | Disability institutions and services, entered through a decision of the MDPH, not by a patient's call.                 |
| 177 MECS, 295, 441, 286, 175, 378, 241, 166, 236, 440, 176, 172, 238, 643                                               | 4,697  | Child protection: placements ordered by a judge or the department.                                                     |
| 300, 330, 436, 374 schools, 616 SPST, 268 school medicine, 609 MDPH, 340, 344, 341, 342, 411, 642 SDIS, 269, 438        | 2,809  | Schools, occupational health, administrations, fire services and legal protection.                                     |
| 698 autre établissement loi hospitalière                                                                                | 1,184  | A catch-all of hospital-law entities (head offices, units of other categories): no single kind of place.               |
| 362 USLD                                                                                                                | 583    | Long-term care units of a hospital: admission goes through the hospital, listed already.                               |
| 425 CATTP, 412, 430, 415 SMPR, 366, 444                                                                                 | 959    | Psychiatric part-time and after-care reached through a CMP or a hospital, both listed; prisons' units.                 |
| 627 propharmacie                                                                                                        | 78     | A doctor's dispensary inside the practice, not a pharmacy.                                                             |
| 132 blood transfusion, 347 health examination centres, 126 spas, 645, 646, 143 vaccination, 637 CLAT, 636, 633…         | 1,414  | Places visited for something else than one's own care (blood donation, a spa cure), or kinds too small to list; later. |

No imaging category exists in FINESS+: imaging practices are the radiologists' (`radiologue`),
and heavy equipment (scanners, MRI) is an authorisation of an establishment already listed.

**Personal data.** An establishment is a legal entity, but its name may be a person's (a
pharmacy is often named after its pharmacist): as for the facilities of the other markets
(docs/adr/0002-multi-country.md, Czechia), the page prints the name as FINESS+ publishes it,
with the article 14 notice of the privacy page and removal on objection (a suppression under
the scheme `FR-FINESS`, which the import honours and the purge applies). What the page does not
need is never stored: the SIRET (which identifies a sole trader), the legal entity's number and
address, the fax and the e-mail.

**Ameli's list of health centres.** `liste-cds` (Cnam, Licence Ouverte 2.0, daily) lists
3,623 health centres, one row per specialty offered, keyed by FINESS ET (`etab_finess`),
with one phone. Matched cautiously, as the practitioners' Ameli phones (#290): a centre's rows are
used only for the page of a health centre (`FR_HEALTH_CENTRE`) with the same number **and** the
same postcode, and only when they agree (one postcode, at most one phone). The phone goes on the
centre's activity (`activities.ameli_phone`) and is shown, with Ameli as its source, where
FINESS+ gives none; the specialties go on its place (`sites.ameli_specialties`), as the
listings they belong to (`FR_AMELI_SPECIALTY_SLUGS`, the first; laboratories, pharmacists,
transport and suppliers left out). A value no longer matched is cleared; a run without the file
changes none. `stats.ameliCds` counts the centres, the matches, those whose number is no health
centre's page, those at another postcode, the phones shown and the centres with specialties.
In the files of 30 November and 2 December 2026, 3,164 centres have a health centre's page with the same number and postcode (2,242 of them with a phone); 194 are at another postcode, 246 are not open in FINESS+ and 19 are filed under another category: none of those is used.

**Measured.** Every open establishment of the kinds kept is placed in a commune (0 unplaced, daily file of 2 December 2026): 50,921 pages. Production's sitemaps of 2 December list 9,304 establishment pages, 7,788 of them of the kinds kept (they keep their URLs: 2,840 health centres, 1,241 hospitals, 1,238 clinics, 558 psychiatric hospitals, 407 laboratories, 397 CMP, 378 PMI, 307 addiction centres, 213 dialysis centres, 157 sexual health centres, 52 maisons de santé; no pharmacy, EHPAD, CMPP or walk-in care had one), the other 1,516 of categories left out, whose pages stay as they were (a practitioner works there). So about **43,100 URLs are new**, about 20,000 of them pharmacies.

A real dry run (`etl:fr --department 75 --dry-run --no-geocode`) on the live files of 1–2 December 2026, against an import of the same files by `main`'s code: +1,758 pages for Paris, all indexable; +246 listing pages; 0 page unpublished; 0 of the 42,280 existing pages changed; no orphan. Paris had 2,417 establishment pages of the kinds kept before (1,095 health centres, 468 hospitals, 412 clinics…). Nationally, the circuit breakers count changed and unpublished pages, never new ones, so the first run trips none: release task `323-fr-establishments` re-imports France with `--force` and no `approve` bound. A first dry run changed 117 existing pages: 13 phones shared by nine practitioners became switchboards once the establishment's own page counted as a tenth; the switchboard count leaves it out since. The dry run took 89 s once the database was warm (16 minutes cold, for the staging guards' commune check over the whole file).

## Removed practitioners

Once a removal is confirmed (a GDPR art. 21 objection checked by an
administrator, or the owner of a claimed page removing it), only the
`directory.suppressions` row stays: country, id scheme, national id, reason
(`objection` or `owner`), who recorded it and when (#116).
`directory.purge_suppressed_practitioners` (migrations 0023 to 0025) deletes the rest
in the app's transaction: places of practice (and the sites nobody else links
to), qualifications, Ameli fields, owner content and photo, former slugs, the
page and search entry, page statistics, error reports, removal and contact
requests, claims on the page, and the person's lines in the last run's staging
and quarantine tables (a quarantined line when one of its fields is their RPPS
or national PP id). The row itself is deleted unless the owner's claim (who
may restore the page from their space) or a practice's agenda
(`care.calendars`) still holds it: that bare row keeps only its owner's
verified claim, is never published, and the next purge after nothing holds it
deletes it. The app refuses a removal while a run holds the import's lock (the
administrator or owner retries after the run), and leaves the listing counts
it could not rebuild to `jobs:tick landing-counts`. Every run calls the function over
all suppressions, and the import never stores their lines again.

To **withdraw an objection** (the practitioner asks for the page back), an
administrator deletes the suppression, then the next run recreates the page
from the registry (a new row, without the former owner content):

```sql
DELETE FROM directory.suppressions
WHERE country = 'FR' AND id_scheme = 'RPPS' AND national_id = '<RPPS>';
```

An owner restores their own removal from the page editor; the registry page
comes back with the next run. To honour an objection received outside the
site, insert the suppression (`reason = 'objection'`, `created_by` = who
decided): the next run deletes the page and its data.

## Closures

Germany's directory of hospitals describes the 31st of December of its
reporting year and is published some eighteen months later; Switzerland's
hospital figures are those of 2023. A hospital that closed since is still in
them, and its page would go on giving its phone and its emergency care as if it
were open (#287). Two things answer it.

**The data's own date.** A source whose publisher dates it behind the import
says so (`RegistrySource.asOf` in `packages/core/src/country/`): Germany's
directory `DESTATIS_AS_OF` (`2024-12-31`), the FOPH's figures
`CH_HOSPITAL_FIGURES_YEAR` (2023). A facility page built from one prints its
date under its sources ("Stand 31. Dezember 2024"), and the import's day as the
day the page retrieved it ("Abgerufen"), never as the data's; the market's
listings and home print the same line. An import that reads a newer edition of
the German directory logs it and records `stats.sources.khv.editionAhead`:
raise `DESTATIS_REPORTING_YEAR` with it, and review the closures.

**A checked-in list of closures.** `packages/etl/src/sources/de/closures.ts`
and `packages/etl/src/sources/ch/closures.ts` list the facilities known closed
since their source's date, or that stopped all inpatient care (an outpatient
centre left on the site is not a hospital). Each entry gives the facility's
key in its list (the end of its page's URL: `…-k1a884746fe` is `1a884746fe`),
the name its list gives it, its town, the day the closure took effect, and the
public statement of it (the operator's or an authority's where there is one,
else a public broadcaster's or a reputable paper's), with a second source when
the first is a report. The lists are versioned and reviewed with the code;
`closureListProblems` (`src/closures.ts`) checks every entry in the tests.

The import applies the list before staging, the way it applies suppressions: a
closed facility's rows are dropped, its twin on another Swiss list is dropped
too (a canton's hospital merged into a closed FOPH site), and its page is
removed in the same run, whatever the count of absences
(`stats.closed`; a claimed page is kept and counted for review, as for an
absence). A removed page answers 404 and leaves the listings, like every
removed page. An entry:

- applies from its closing day on, so a closure announced for a date to come
  may be listed early (`stats.closures.pending`); add it only once the date is
  firm, since announced closures are often postponed;
- applies only while its key holds the name it records: an entry whose key
  holds another name is logged and left out (`stats.closures.renamed`), never
  applied to the wrong facility;
- is reported absent once its source no longer lists the facility (a newer
  edition dropped it, `stats.closures.absent`): it can then be deleted.

The entries in force are part of what a run reads (`stats.closures.digest`): a
new entry, or one whose day has come, runs the import on unchanged files, and
`--approve` refuses a blocked run whose closures changed since. To list a
closure, add the entry and let the next scheduled run (or a release task) apply
it; to withdraw one, delete it, and the next run lists the facility again.

The lists were seeded on 1 December 2026 from the Bündnis Klinikrettung's list
of closures and gesundheitsmarkt.de's tracker for Germany (neither cited
alone), and from news reports for Switzerland, where no list of closures
exists: 34 German sites and 4 Swiss ones. InEK's register of hospital sites
(krankenhausstandorte.de) records each site's end of validity, but its download
needs a registered account and is not used.

## Data ownership

The import owns the registry columns and never touches practitioner data:
`practitioner_profiles`, `practitioner_opening_hours`, `practitioner_absences`,
`practitioner_new_patients`, `practice_sites`, `structure_professionals`,
`practitioner_slug_aliases`, `suppressions`, the pages of territories (`territories` and its tables),
`practitioners.slug` (after creation), `claim_status`, `owner_org_id`,
`next_free_at`, and `activities.hidden`. This is enforced by the database: the `apercura_etl` role
has column-level `UPDATE` grants on `practitioners` and `activities` and at most
`SELECT` on practitioner-owned tables (nothing on opening hours, absences, new
patients, practice sites, the professionals of structures and territories).

## Database roles

Migration `0004_database_roles` creates three `NOLOGIN` roles idempotently:

| Role                | Access                                                                          |
| ------------------- | ------------------------------------------------------------------------------- |
| `apercura_app`      | read/write on `directory`, `care`, `locum`, `messaging` and `billing` (web app) |
| `apercura_etl`      | `directory` only, table by table; nothing on the other schemas                  |
| `apercura_readonly` | read-only on `directory` and `care` (support, audits)                           |

Migration `0016_retention_and_closures` adds a fourth, `apercura_jobs`, with no
table privilege at all: it may only call `care.purge_audit_events()` (the
audit log retention of `jobs:tick`, `DATABASE_URL_JOBS`). The read-only role
does not read the address and browser of practitioner sessions.
Migration `0062_locum` adds the `locum` schema ([locum.md](./locum.md)), which holds practitioners'
personal data: `apercura_app` alone may use it, the other three roles have no access to it.
Migration `0074_messaging` adds `messaging` ([messaging.md](./messaging.md)) under the same rule.
Migration `0080_billing` adds the schema `billing` ([billing.md](./billing.md)) under the same rule.
`apercura_app` holds nothing on `release_task_runs` (0044): the public import
status reads it through `directory.release_task_status()` and
`directory.import_run_status()` (migration 0057, `SECURITY DEFINER`), which
return no free text ([Reading production's state](#reading-productions-state)).

Passwords are never set in migrations. Set them once per environment, with a
superuser or the database owner:

```sql
ALTER ROLE apercura_etl WITH LOGIN PASSWORD '<generated secret>';
ALTER ROLE apercura_app WITH LOGIN PASSWORD '<generated secret>';
ALTER ROLE apercura_jobs WITH LOGIN PASSWORD '<generated secret>';
```

then use `DATABASE_URL_ETL=postgres://apercura_etl:…@host/db` for the import.
On a managed database where the migration user cannot `CREATE ROLE`, create
the four roles beforehand (the migration then only applies the grants). New
directory tables are not visible to `apercura_etl` until a migration grants
them explicitly (there are no default privileges for that role on purpose).
The grants use the `MAINTAIN` privilege, so PostgreSQL 17 or later is required.

`apercura_etl` may not write a practitioner's `slug`, `claim_status`,
`owner_org_id` or `next_free_at` (what practitioners own). Spain's and Italy's
pages take the slug of a new name (#291) through `directory.follow_renamed_slugs`
(migration 0053, `SECURITY DEFINER`), which moves a Spanish or Italian page
only, and only to a slug that ends with the same key. Production runs every
import as this role, so a statement that writes a column the role lacks fails
the whole run ("permission denied for table practitioners": every Spanish and
Italian import from 1 December 2026 until #343), whatever the rows: PostgreSQL
checks the columns of an `ON CONFLICT DO UPDATE SET` when it plans it. The
integration tests import as the superuser; the ES and IT tests run their rename
as `apercura_etl` (the `role` startup parameter in the URL,
`?role=apercura_etl`, which postgres.js passes on), and so should a test of any
import that writes a new column.

`directory.pharmacy_duty` (migration 0058, the pharmacies on duty) is the one
directory table `apercura_app` only reads: `apercura_etl` holds `SELECT`,
`INSERT` and `DELETE` on it, and the app's default write privileges are revoked
([On-duty pharmacies](#on-duty-pharmacies-every-market)).

`apercura_etl` has `MAINTAIN` on the staging tables and taxonomy mirrors only.
The directory tables a run writes (practitioners, activities, sites, places,
qualifications, read models, outbox) are analyzed inside the run's transaction
(#90) through `directory.analyze_import_tables` (migration 0054,
`SECURITY DEFINER`), which runs only `ANALYZE`, only on that list, and fails
rather than skip a table. `MAINTAIN` on them would also allow `VACUUM FULL`,
`CLUSTER`, `REINDEX` and `LOCK ... IN ACCESS EXCLUSIVE MODE` on the tables the
site reads. A plain `ANALYZE` of a table the role may not maintain does not
fail: PostgreSQL skips it with a warning ("permission denied to analyze …,
skipping it"), which is how every production import ran without these
statistics until #345. The import's pool now prints PostgreSQL warnings to
stderr (`PostgreSQL warning: …`), and
`packages/etl/test/import-role-analyze.test.ts` runs every analyze step as
`apercura_etl` and fails on any warning.

## Scheduled task (Clever Cloud)

The import runs inside the HDS perimeter, so database credentials never leave
it. It uses the same build as the web app.

1. Create a **Clever Task** application from the same repository (Node.js/Bun
   runtime) whose run command is `bun run etl:fr`, in the Paris zone, attached
   to the same PostgreSQL add-on. Give it only these environment variables:
   `DATABASE_URL_ETL` (role `apercura_etl`), `APP_URL`, `REVALIDATE_SECRET`,
   `ETL_PROFESSIONS` (unset: the default list) and optionally `ETL_WORK_DIR`.
   Size it for the measured peak memory below plus headroom; the task needs
   about 1.2 GB of temporary disk for the downloads.
2. Clever Tasks do not run `clevercloud/cron.json` themselves: the web app's
   `clevercloud/cron.json` restarts the task every Monday at 03:00 UTC
   through `clevercloud/cron/etl-weekly.sh` (Clever Tools, with a token
   restricted to that task and `ETL_TASK_APP_ID`). Step by step in
   [deploy-clever-cloud.md](./deploy-clever-cloud.md#6-import-task).
3. Alert when a run fails or is blocked (non-zero exit code: `1` failed, `2`
   blocked) and when the last `succeeded` row of `etl_runs` is older than nine
   days.

A blocked run is resolved by an operator: read `etl_runs.guards` and
`stats.blockedExamples`, then run `bun run etl:fr --approve=<run_id>` once.
A block a PR expected can be approved by its release task, within a bound
([Release tasks](#release-tasks)).

Self-hosting: `docker/compose.selfhost.yml` runs the import on demand
(`docker compose … run --rm etl --department 75`) and weekly from its
`scheduler` service, with the `apercura_etl` role (see
[self-hosting.md](./self-hosting.md#first-import)). A single department imports
in a few minutes.

## Measured run (department 75, 21/11/2026)

Laptop, local PostGIS 17, files of 19–21/11/2026, role `apercura_etl`:

|                      | First run                                                                                                                   | Rerun (`--force`, same files)    |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Duration             | 255 s (114 s download)                                                                                                      | 159 s (84 s download), 0 changes |
| Peak RSS (OS)        | 822 MB                                                                                                                      | 815 MB                           |
| Practitioners merged | 34,784 (doctors 29,521, dentists 4,016, midwives 1,247)                                                                     | —                                |
| Indexable            | 28,930                                                                                                                      | —                                |
| Sites                | 20,528: 15,868 geocoded at the address, 658 at the street, 2,418 from FINESS+, 1,580 at the commune centroid, 4 not located | —                                |
| Ameli matched        | 11,117                                                                                                                      | —                                |
| Cache tags           | 97,709 (sent as coarse tags)                                                                                                | 0                                |

The first online run after migration `0015_geocoder_labels` geocodes every
cached address again for its label and changes the street line of many pages,
so it is usually blocked by the 10% breaker: review it and approve it with
`--approve=<run_id>`.

These figures predate nurses in the default scope: expect a longer merge and
geocoding step on the first run with them (new sites), and more practitioners
per department.

An unchanged run stops after the download (`skipped`, 101 s, 121 MB). The
whole file is parsed and staged even with `--department`, so memory and
parsing time are about the same for a full-France run; the merge grows with
the number of practitioners.

## Local development and CI

```sh
POSTGRES_PORT=5433 docker compose -f docker/compose.yml up -d postgres
bun run db:migrate
bun run etl:fr --source-dir packages/etl/fixtures/fr --offline     # synthetic data
ETL_TEST_DATABASE_URL=postgres://… bun run --cwd packages/etl test  # destructive: use a throwaway DB
```

`packages/etl/fixtures/fr` holds **synthetic** files in the exact source
formats (same 56-column header, Luhn-valid RPPS in the unused `1999999…`
range, made-up names, ARCEP fiction phone numbers), generated by
`packages/etl/fixtures/generate.ts`. The place files are a small subset of the
public geo.api.gouv.fr data. Never commit real registry rows.

The CI `etl` job applies the migrations to a PostGIS service, runs
`etl:fr --dry-run` on the fixtures, then the integration test (an import
without nurses, then one with them that no guard blocks and that leaves their
salaried activities out, import twice with zero changes the second time,
truncated file, removal after two runs, circuit breaker and `--approve`, suppressed lines dropped before staging
and only the suppression left through two imports, the page back once it is withdrawn, owner data untouched, street
labels from a local mock of the geocoder). Dry runs
commit nothing but the places reference data, imported before the merge when
the table is empty.

## Release tasks

Some changes only reach the data through an import: a new rule that files a
market's establishments differently, a market's first import, the places'
other names. Nobody has a shell on the production server: it runs only
`migrate` once per deploy, then the scheduler. So a PR does not leave
"operator steps" any more. It adds **release tasks**, one file each, to
[`packages/etl/src/release-tasks/`](../packages/etl/src/release-tasks/),
and the scheduler runs each one once, soon after the deploy that ships it:

```sh
bun run etl:release-tasks            # run the pending tasks (what the scheduler does)
bun run etl:release-tasks --list     # every task's state, failures, interruptions, last attempt
```

A task has a stable `id` (`<issue or PR>-<what>`), an `etl:*` command and its
flags, and a `reason` that cites the PR. It may also have:

- `markets`: the task runs only when one of these markets has places in the
  database. Otherwise it is recorded `skipped` and never runs later. Every
  task that re-imports a market sets it, so a self-hosted or fixture database
  without that market is left alone. It is for re-imports only, never for a
  market's first import: the skip is final, so a market's opening tasks (its
  places, its import, its other names) with `markets` would be skipped for
  good on every database that does not have the market yet, production
  included. Croatia's `251-hr-*` made that mistake, and `273-hr-*` open it.
- `after`: tasks that must succeed (or be skipped) first. If one of them was
  blocked or given up, this task is skipped. The skip holds only while that
  task stays given up: one that runs again (below) takes this task with it.
- `approve`: a bound on the circuit-breaker block the PR expected (below).

### How a run goes

`etl:release-tasks` reads `directory.release_task_runs` (migration 0044, one
row per attempt: task, attempt, status, command, start, end, exit code, the
`etl_runs` row it ended on, the run it approved, a detail).

1. **Nothing pending**: one query, a log line, exit 0. No lock is taken.
2. **Lock**: it takes the imports' advisory lock once for the whole batch. If
   another import holds it, it logs that the pending tasks wait, records
   nothing and exits 0. The next run (15 minutes later) tries again.
3. **Each pending task, in order (below), one at a time**, as its own
   process (`bun /app/cli/etl.js <command> …` in the image). The command is
   the market's `ETL_<CC>_SCHEDULE_ARGS` (`ETL_SCHEDULE_ARGS` for France)
   followed by the task's flags, so an operator's narrower schedule is kept
   unless the task names its own lists. The process runs under the runner's
   lock: `ETL_IMPORT_LOCK_HOLDER` gives it the backend pid that holds the
   lock, and `acquireImportLock` checks in `pg_locks` that this backend really
   holds it. Otherwise the process refuses as if another import were running.
   No scheduled import can start in the middle of the batch, and the steps of
   a task (places, then import, then other names) are never interleaved with
   another import.
4. **Outcome** of each attempt:
   - exit code 0: `succeeded`;
   - exit code 2 with a blocked import run: approved within the task's bound
     (below), otherwise `blocked`. A blocked task is never retried. It waits
     for a person and does not hold up the tasks that do not depend on it;
   - any other exit code (1 failed, 3 a list left out): `failed`. The batch
     stops there, because the tasks after it may depend on it, and the next
     run retries the task. After the third failure the task is given up and
     the batch goes on;
   - an attempt still `running` when a run takes the lock died with its
     process (a redeploy restarts the scheduler). It is recorded `interrupted`
     and retried. An interruption is not a failure: a long task (Finland's
     re-import takes about 30 minutes) may be cut short by several deploys in a
     row. Interruptions have their own cap, 10, only so that a task that kills
     its process every time (out of memory) does not run forever; the tenth
     gives the task up, with exit code 1 like a failure. The run tells a dead
     attempt from a live one by the lock: it marks `running` rows only once it
     holds the lock, and a live attempt's run holds it until it ends (a session
     lock, released by Postgres when that process and its connection are gone).
     Before #297 interruptions counted as failures. A task given up by them
     alone (fewer than three `failed` attempts) is pending again, and so is a
     task skipped because it was given up: no new task id is needed.
5. The lock is released. The output is a JSON line in the style of
   `jobs:tick`: `{"job":"release-tasks","status":"done|idle|locked|off|failed|blocked","pending":…,"ran":[…]}`.
   The exit code is 1 when a task failed and 2 when one was blocked, so the
   scheduler's alerting sees them.

### Approving within a bound

A re-import that removes pages trips the 1% `breaker.unpublished` breaker on
purpose (see [Pipeline](#pipeline), step 7), and a person used to approve it
with `--approve=<run_id>`. A task may carry that approval itself, for the
change its PR measured:

```ts
approve: { maxUnpublished: 0.04 }   // breaker.unpublished up to 4% of the market's indexable pages
approve: { maxModified: 0.15 }      // breaker.modified up to 15% of its pages
approve: { maxUnpublished: 0.18, sameFiles: true }
```

When the import exits with code 2, the runner reads the blocked `etl_runs`
row. It approves only when **every** failed guard is a breaker that the bound
names and the share measured in `stats.readModels.pages` is at or under the
bound. A source guard, an integrity guard, a breaker without a bound, a share
above the bound, or a run without page counts is recorded as `blocked`, with
the guard's detail. It is never approved, and the task is not retried. Within
the bound, the runner logs the measure and reruns the same command with
`--approve=<the blocked run>` at once, so that the files are still the ones the
blocked run saw. `sameFiles` keeps the download (`--work-dir`) and approves on
it (`--source-dir`). Finland's live catalogue needs it: no two downloads of it
are the same. If the approval fails (the files changed in between), the attempt
is `failed` and the next run starts over. Set a bound at about twice the PR's
measure, and only where the PR expected a block.

A blocked task is resolved by a person, as before: read the import run named in
the task's `detail` (`etl_runs.guards`, `stats.blockedExamples`), then approve
it by hand, or add a new task with a new id and a bound that fits. Without a
shell on the server, `/api/status/imports` (below) names the guard and its
measure.

### Reading production's state

Nobody can read production's database or logs. When `374-es-reimport` (#374)
did not take effect, the only way to tell a block from a task given up was to
reproduce the whole import (#382, as #364 before it). So the app publishes what
the runner and the imports recorded, read-only, at **`GET /api/status/imports`**
(JSON, `Cache-Control: no-store`, linked from nowhere):

```json
{
	"status": "ok",
	"generatedAt": "2026-12-04T12:00:00.000Z",
	"releaseTasks": [
		{
			"id": "374-es-reimport",
			"state": "blocked",
			"attempts": 1,
			"failures": 0,
			"interruptions": 0,
			"lastAttempt": {
				"status": "blocked",
				"startedAt": "2026-12-04T02:00:00.000Z",
				"finishedAt": "2026-12-04T02:30:00.000Z",
				"exitCode": 2,
				"failure": null,
				"block": {
					"class": "above_approval_bound",
					"approvalBound": 0.18,
					"guards": [
						{
							"name": "breaker.modified",
							"approvable": true,
							"share": 0.4203,
							"measure": "breaker.modified 42.03% > bound 18.00%"
						}
					]
				}
			}
		},
		{
			"id": "t-broken",
			"state": "gave_up",
			"attempts": 3,
			"failures": 3,
			"interruptions": 0,
			"lastAttempt": {
				"status": "failed",
				"startedAt": "2026-12-04T02:00:00.000Z",
				"finishedAt": "2026-12-04T02:30:00.000Z",
				"exitCode": 3,
				"failure": "source_left_out",
				"block": null
			}
		}
	],
	"imports": [
		{
			"source": "es",
			"status": "blocked",
			"startedAt": "2026-12-04T02:00:00.000Z",
			"finishedAt": "2026-12-04T02:30:00.000Z",
			"lastSucceededAt": "2026-12-03T02:40:00.000Z",
			"failedGuards": ["breaker.modified"],
			"leftOut": [{ "source": "es-regcess-08", "stage": "fetch" }]
		}
	]
}
```

- **`releaseTasks`**: every task with at least one attempt, in the order of
  its first attempt. A task the runner has not reached yet is not listed: the
  runner goes in order, so it is pending behind the last one listed. `state` is
  the runner's own (`pending`, `succeeded`, `blocked`, `skipped`, `gave_up`, as
  `etl:release-tasks --list` says it); `lastAttempt.status` is the last row's
  (`running`, `succeeded`, `failed`, `blocked`, `skipped`, `interrupted`).
- **`failure`**, for a failed or interrupted attempt, a class read from the
  runner's columns, never its message: `import_failed` (the import exited with
  an error), `source_left_out` (exit code 3: it ran, but left a list out),
  `approval_failed` (approving within the bound failed), `runner_error` (no
  exit code: the runner could not start or record the import), `interrupted`.
- **`block`**, for a blocked attempt: its `class` (`no_approval_bound`,
  `above_approval_bound`, `not_approvable` for a guard no approval overrides,
  `blocked_after_approval`, `no_blocked_run`, `blocked`), the task's
  `approvalBound` it went above, and the blocked run's failed `guards`: name,
  whether an approval may override it, and its `share` when the guard measures
  one (the digits its detail ends with), with a `measure` that reads them.
- **`imports`**: per `etl_runs.source` (a market, or `places`…), its last run
  that was not a dry run, the last success, the names of the guards that
  failed, and the lists it left out (`stats.sourceErrors` keys) with the stage
  each failed at (`fetch`, `parse`, `guards`, `other`).

It reads through two `SECURITY DEFINER` functions of migration 0057,
`directory.release_task_status()` and `directory.import_run_status()`, which
only `apercura_app` and `apercura_readonly` may call; the app's role still
holds no privilege on `release_task_runs`. They never return a column of free
text: `detail`, `error`, a guard's detail, a list's error, the command, the
files' URLs. What they read from those is a fixed word picked by a pattern, or
digits; a guard or list name out of `[A-Za-z0-9_.:-]` reads `guard` or is left
out, and the app checks every value against the same vocabularies again
(`apps/web/src/server/queries/import-status.ts`). The function derives the
states as `taskStates` does, with the caps (`MAX_ATTEMPTS`, `MAX_INTERRUPTIONS`)
as its parameters' defaults; a unit test keeps them equal, and the integration
test compares both on the runs it makes.

So, for a task that did not take effect: `state` `blocked` with its guard and
measure is for a person (approve, or a new task with a bound); `gave_up` with
`source_left_out` or `import_failed`, and the market's `leftOut`, says which
list was missing and at which stage. Either way, a new task with a new id runs
it again (`382-es-reimport`).

### Writing a task

A task is a file of `packages/etl/src/release-tasks/` that default-exports it,
named `<order>-<id>.ts`. A new task's `<order>` is the issue or PR number its id
starts with, on four figures: `0305-305-se-reimport.ts` holds the task
`305-se-reimport`.

```ts
import type { ReleaseTask } from "../release-tasks";

export default {
	id: "305-se-reimport",
	command: "etl:se",
	args: ["--force"],
	reason: "#305: …",
	markets: ["SE"],
} satisfies ReleaseTask;
```

Nothing else is edited: no list, no import. Two PRs never share an issue
number, so two PRs adding tasks at the same time never add the same file nor
touch the same line, and never conflict. The rules are also in the
directory's [README](../packages/etl/src/release-tasks/README.md).

- **Order**: tasks run by the number of their file name, then by name. Files
  `0001` to `0037` are the tasks of the single list the files replaced (#304),
  numbered by their place in it; every later file is numbered by its issue, so
  it runs after the tasks of earlier issues. Several tasks of one issue run in
  the order of their names (`-1`, `-2`). Order among unrelated tasks hardly
  matters: a real dependency is written with `after`.
- **Gathering**: `packages/etl/src/release-tasks.ts` gathers the files with a
  Bun macro (`release-task-files.ts`, imported `with { type: "macro" }`). Bun
  runs it when it transpiles the registry, under `bun` as when
  `docker/build-cli.ts` bundles the image's CLI, and writes the tasks into the
  code as data: the image carries neither the directory nor a list of imports.
  Vitest reads the same files at run time. A file out of the pattern, without a
  default export, or whose id is not its name's, fails the tests, the CLI and
  the image's build rather than being left out.
- **Append only, and never rename.** The id is what the table remembers.
  Renaming a task runs it again. Editing a task that already ran changes
  nothing. To run something again, add a task with a new id. Never renumber or
  remove a file.
- **Name the task's markets** whenever it only makes sense with that market's
  data. Leave `markets` out only for what every database needs (`etl:outbox`)
  or for a market's first import, which runs everywhere as the scheduled import
  would a few days later.
- **Places before other names**: `etl:places --country <cc>`, then the
  market's import, then `etl:place-names --country <cc>`, ordered with `after`.
- **`--force`** when the change is in the code and not in the files: an
  unchanged file otherwise ends the run as `skipped` and applies nothing.
- `validateTasks` (run by every invocation and by the unit tests) rejects a
  duplicate id, an `after` on a task that is not listed before, a bound that
  is not a share, and a literal `--approve`.

### Trigger: the scheduler, every 15 minutes

The tasks run from the scheduler (`docker/crontab`,
`*/15 * * * * apercura etl:release-tasks`) and not from `migrate`.

- `migrate` gates the app's start (the app waits for it to succeed). An hour
  of imports there would hold the deploy for an hour, and a failed import
  would fail the deploy.
- `migrate` runs as the superuser. The imports run as `apercura_etl`, which
  cannot reach patient data.
- Every 15 minutes is soon enough after a deploy, and costs nothing when
  nothing is pending (one query on a small table, no lock). It is also the retry loop
  for a failed task and for a run that found the lock taken.
- Supercronic does not start a job again while its previous run is still
  going, and the lock covers any other overlap.

`ETL_RELEASE_TASKS=false` (`docker/compose.app.yml` passes it to the scheduler)
turns the trigger off. The command then logs `off` and exits. The Docker smoke
test sets it, because the stack imports the synthetic fixtures and must not
download a real market. The smoke test still checks `--list` and the switch.
CI's `etl` and `e2e` jobs never start the scheduler, so their fixture imports
are neither repeated nor disturbed.

### Tests

`packages/etl/src/release-tasks.test.ts` pins the ids of files `0001` to
`0037` in their order, checks that every later file is numbered by its issue,
that every file is gathered, and that the CLI Bun bundles carries the same
tasks, in the same order, as the files.
`packages/etl/src/release-runner.test.ts` covers the checked-in tasks (valid,
places before names), order and one-at-a-time, the lock passed to each import,
idempotence (a second run is idle and takes no lock), the retry cap, lock
contention, interrupted attempts, `markets` and `after`, and every approval
case. `packages/etl/test/release-tasks-integration.test.ts` creates and
migrates a fresh database next to `ETL_TEST_DATABASE_URL`'s. On the Maltese
fixtures it runs places, then the import as real `etl:*` processes under the
runner's lock, a skipped task and a failing one. It then checks the retries,
the idle run, lock contention, and that a process given a pid that does not
hold the lock refuses to run. It ends by reading `directory.release_task_status()`
as `apercura_app` and checking that it agrees with the runner on every task.
`apps/web/src/server/queries/import-status.integration.test.ts` reads the
status as the app's role on synthetic rows full of free text (an error, a
path, a URL, SQL, a name) and checks that none of it reaches the answer;
`apps/web/e2e/import-status.spec.ts` checks the route on the built app.

## Postcodes in the search (every market)

A postcode typed in the search's "Où ?" is read **in the format of the market
searched only** (`parseSearchPostcode`, `packages/core/src/postcode.ts`), the
same way by the search page (`matchPlaces`) and the suggestions
(`suggestPlaces`): `33100` is Tampere's in Finland, `75008` Uppsala's in Sweden,
never a French postcode from those markets' pages, and a search never moves to
another market because of a postcode (#219).

| Markets                | Format read (written form stored)                         |
| ---------------------- | --------------------------------------------------------- |
| CH, AT, NO, SI, CY     | four figures (`8001`, `0150`, `2270`)                     |
| FR, DE, IT, ES, FI, EE | five figures (`33100`, `00184`)                           |
| SE                     | five figures, also written `411 22` (stored `411 22`)     |
| PL                     | `33-390` or `33390` (stored `33-390`)                     |
| CZ                     | `385 01` or `38501` (stored `385 01`)                     |
| LV, LT                 | `LV-1050` or `1050`, `LT-01100` or `01100`                |
| GB                     | `TR18 4EL`, or the outward code alone (`TR18`)            |
| IE                     | an Eircode (`D02 X285`), or its routing key alone (`D02`) |
| MT                     | `MRS 2202`                                                |
| IS                     | three figures (`101`, `600`), also written `IS-600`       |

**A postcode is a point (#366).** A postcode typed in "Où ?" (alone, or
followed by its town as the suggestions write it, `20144 Hamburg`,
`searchPostcodeOf`) lists the places of care **nearest its point, nearest
first**, of the kind "Qui ?" asks, or by name, or all of them
(`postcodePoint`, `apps/web/src/server/queries/postcodes.ts`; the list is
`searchPractitioners` near a point, as "near me"). The heading names the
postcode and the place it is in, in the page's language ("Near 20144
Hamburg"); a postcode several places share (Slovenia's 1000, Croatia's 10000)
never asks which place. The search never redirects a postcode to a place's
listing page.

The points are in `directory.postcodes` (migration 0055), one row per code in
the market's written form, written by `etl:postcodes`:

| Markets             | Source (`source`)                                                                       | Codes                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| every market        | GeoNames' postal codes (`https://download.geonames.org/export/zip/<CC>.zip`, CC BY 4.0) | every code (the mean of its localities' points), CEDEX codes left out in France          |
| IE, MT, NL          | the same                                                                                | the routing keys (`D02`), the letters (`VLT`), the four figures (`1012`) only            |
| GB (`gb-codepoint`) | Code-Point Open (OGL), the archive `etl:gb` reads                                       | each postcode sector (`SW1A 1`) and outward code (`SW1A`): the mean of its units' points |
| GB, NI              | GeoNames                                                                                | Northern Ireland's outward codes (`BT1`), which Code-Point Open leaves out               |

A postcode's point is looked up under the postcode itself, then the areas
holding it (`postcodePointCodes`: `SW1A 1AA` → `SW1A 1` → `SW1A`, `D02 X285` →
`D02`, `VLT 1000` → `VLT`, `1012 AB` → `1012`). A code no list carries
(`00-001`, a post office box's) and the start of one typed alone (`20`, once no
place answers it) stand for the centre of the codes sharing their longest start
(`postcodePrefixes`, down to two figures), when those lie within 25 km of it:
Hamburg's `20…`, never Saxony's `01…`.

Each code is placed in a place of its market (`place_id`), which names it and
tells the area gaps (#347): the place whose own postcode list has it (an
arrondissement before its city, the nearest of several), else the place most of
its places of care are in (by the code's area in GB, IE, MT, NL), else the place
whose boundary holds its point (`place_lookup`), else the nearest place's centre
within 30 km, else none (the source's town names it). A postcode in an area its
market's sources leave out (Slovakia's six regions without a register, a kind
listed in some Länder only, the north of Cyprus) says so first, then lists the
nearest places of care there are (`nearGapOf`, `apps/web/src/server/near-gap.ts`).

```sh
bun run db:migrate                                # 0055: the table, its indexes and grants
bun run etl:postcodes --dry-run                   # every market: counts, then roll back
bun run etl:postcodes                             # every market, after their places (36 s, 0.4 GB)
bun run etl:postcodes --country de,pl             # some markets
```

Production loads it with the release task `366-postcodes` (123,273 codes in 25
markets, measured on 3 December 2026). Each market is written in its own
transaction and its own `etl_runs` row (`<cc>-postcodes`): its rows are
replaced whole, and an empty download keeps them. `--source-dir` reads `<CC>.txt`
(or `.zip`) and `GB-codepoint.csv` (or `codepo_gb.zip`), as the fixtures do
(`packages/etl/fixtures/postcodes`, synthetic rows beside the fixtures' places).
`ETL_GEONAMES_POSTCODES_URL` overrides GeoNames' address,
`ETL_GB_POSTCODES_URL` Code-Point Open's. GeoNames is credited "GeoNames,
geonames.org (CC BY 4.0)" with a link on every market's data page
(`postcodesRow`). Run it again after a market's places change (a new market, a
reform of its municipalities), or yearly: postcodes seldom move.

Without a point (before the first load, or a code none of the sources has), a
postcode is read as before (`placesByPostcode`,
`apps/web/src/server/queries/search.ts`), its places being, in this order:

1. the places whose own postcode list has it (`places.postcodes`, from the
   places import): France (API Géo, Licence Ouverte), Switzerland (swisstopo's
   locality directory), Slovenia, Cyprus (Cyprus Post's table) and, in
   Germany, the postcode of each Gemeinde's seat only (GV-ISys);
2. else the places its places of care are in, by the postcode their address
   gives (`sites.postcode`, which every import stores in the market's written
   form). A place holding less than a tenth of the code's places of care is
   left out;
3. else, for a whole UK postcode, Eircode or Maltese postcode, the places of
   its area (outward code, routing key, letters), found the same two ways.

When several places share it, the search takes the first (the largest) rather
than asking which.

What this leaves out: GeoNames' points of most countries are estimated by
matching place names (its `accuracy` column), so a rural code's point is its
main locality's rather than its area's centre; Ireland's Eircodes and Malta's
postcodes are searched from their routing key's or letters' point only (the
full lists are not open data); the Netherlands' full postcodes (`NL_full`) are
not read: their four figures' point is near enough.

## Cities that are a region, and the places' other names (every market)

**A city that is a region.** A region of a market whose regions have pages
(`REGION_LISTING_MARKETS`: GB, IT, CH, PL, LT) is found by its name ("Lazio",
"Ticino", "Scotland") and lands on its listing page, which lists all its places
of care and links to its departments. Where a commune bears its region's name
inside it, the commune wins ("Zürich" is the city, not the canton), except for a
region that _is_ the city (`CITY_IS_REGION`, `apps/web/src/lib/places.ts`):
**London** (ONS `E12000007`). OS Open Names has one point called London, in
Westminster, so its town is Westminster's (41 practices); "London" now means the
region (33 local authorities, about 4,600 practices), whose page links to its
boroughs. A search for a name in London reads every borough's practices. Other
large cities were checked: Birmingham, Manchester, Leeds, Glasgow and Cardiff are
one authority each, whose post town holds nearly all its practices; Dublin and
Cork are census towns that already include their suburbs (and now their
localities, below); Paris, Wien, Praha and the other department cities keep their
rule (their city page is their department's).

**Other names.** "Où ?" also finds a place by another of its names, in the search
page (`matchPlaces`, and `matchPlacesAcross` for the other markets) and in the
suggestions (`suggestPlaces`) alike, from `directory.place_names` (migration
0040): one row per name, written by the source that gives it, matched by
`directory.place_name_key(name)` (`text_norm` after Cyrillic letters are written
in Latin ones, so "Нарва" has a key). A market's own names always come first:
another name is read only where no place of the market bears the name typed
(Kinsale the town, never Cork's locality of that name). The suggestions print the
name typed, with the place it belongs to ("Tallaght · Dublin · County Dublin").

| Source (`source`)    | Markets                                        | What it gives                                                                                                                                                             | Written by                                                                     |
| -------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `ie-places`          | IE                                             | the gazetteer's localities inside each census town (Tallaght, Blanchardstown, Ballincollig), their Irish names, and `IE_MANUAL_ALIASES` (Douglas, Newpark)                | `etl:places --country ie` (and backfilled by 0040 from `place_lookup.aliases`) |
| `fi-places`          | FI                                             | Statistics Finland's Swedish names of the municipalities (Vasa, Helsingfors, Åbo, Mariehamn), CC BY 4.0, already credited                                                 | `etl:places --country fi` (and a first `etl:fi`)                               |
| `geonames`           | SE, FI, EE, LV, LT, CY, NL, BE, NO, SK, AT, IT | GeoNames' populated places (seats, or 500 inhabitants and more) and their alternate names in the catalogs' languages and Russian, Ukrainian and Belarusian                | `etl:place-names --country <cc>`                                               |
| `mt-places`          | MT                                             | `MT_LOCALITIES`' Maltese names and the parts and English names of each locality (Marsalforn, St Julian's, Buġibba), which also place the pharmacies (#347)                | `etl:places --country mt` (and a first `etl:mt`)                               |
| `fr-former-communes` | FR                                             | geo.api's communes déléguées and associées, each on the commune that absorbed it (Berneval-le-Grand on Petit-Caux), the list `etl:fr` places structures with (#261, #347) | `etl:place-names --country fr`                                                 |

GeoNames (`https://download.geonames.org/export/dump/<CC>.zip` and
`.../alternatenames/<CC>.zip`) is published under **CC BY 4.0**; it is credited
"GeoNames, geonames.org (CC BY 4.0)" with a link in the sources of the data
pages and the privacy pages of the markets it is read for, in every catalog. Historic names,
codes (IATA, UN/LOCODE), links and postal codes are left out. A locality is given
to (`packages/etl/src/sources/geonames/place-names.ts`):

- **SE, FI, NO**: the municipality of its administrative code (the second-level
  code is Sweden's `kommunkod` and Norway's `kommunenummer`, the third-level code
  Finland's municipality code): Visby → Gotland, Mölnlycke → Härryda, Södermalm →
  Stockholm, Ivalo → Inari, Jessheim → Ullensaker, Kirkenes → Sør-Varanger,
  Sandvika → Bærum;
- **AT, IT** (#347): the Gemeinde or comune of its third-level code (Statistik
  Austria's Gemeindekennziffer, ISTAT's code of the comune): the former
  Gemeinden merged into another (Oberzeiring → Pölstal), a comune's frazioni and
  main localities (Lampedusa → Lampedusa e Linosa, Fregene → Fiumicino) and
  South Tyrol's German names (Bozen → Bolzano);
- **EE, LV, LT, CY**: the nearest place within 25 km bearing one of its names
  (Narva linn for Narva, whose names include Нарва; Rīga for Riga; Λεμεσός for
  Limassol); **CY** else its district by its first-level code (Famagusta, outside
  the areas the census covers, → Επαρχία Αμμοχώστου).

A name several localities give to different places stays with the largest when
it has ten times the people of the next one (Södermalm is Stockholm's district,
not Härnösand's hamlet), else with each (the search asks which). Each source
replaces its own rows only, in one transaction, and refuses to empty them: no
places import removes another source's names, and a removed place keeps its
names (only current places are found).

```sh
bun run db:migrate                              # 0040: the table, its indexes, two functions; copies Ireland's names
bun run etl:places --country fi                 # Statistics Finland's Swedish names
bun run etl:place-names --country se,fi,ee,lv,lt,cy,no,at,it   # GeoNames (a few MB per market), after each market's places
bun run etl:place-names --country fr            # France's former communes (geo.api, about 2,600), after its places
bun run etl:places --country ie                 # only for Kilkenny's Newpark (IE_MANUAL_ALIASES), then etl:ie
bun run etl:ie                                  # re-places the nursing homes (Ballyraggett, Newpark)
```

`ETL_GEONAMES_URL` overrides `https://download.geonames.org/export/dump`;
`--source-dir` reads `<CC>.txt` and `<CC>-alternatenames.txt` (or `.zip`), as the
fixtures do (`packages/etl/fixtures/geonames`, synthetic rows in GeoNames' format).
GeoNames changes daily; reading it again monthly, or after a places import, is
enough.

Ireland's nursing homes are placed by the town their address names
(`IeLocator`, `packages/etl/src/sources/ie/locate.ts`): a town spelt with a
letter doubled or not is also read in its county ("Ballyraggett" for
Ballyragget, keys of five letters or more, one town only), and Newpark, a suburb
inside Kilkenny's built-up area with no gazetteer point, is one of Kilkenny's
other names.

What this leaves out: GeoNames is read for the markets above only; the other
markets' localities (the UK's suburbs outside OS Open Names' towns, Germany's
Ortsteile) would take a rule of their own per market. A locality GeoNames counts
under 500 inhabitants (and that seats no division) is not read.

## On-duty pharmacies (every market)

`etl:duty` refreshes, every hour, the pharmacies on duty of each market that
publishes an open rota (`DutySource`, `packages/etl/src/duty`): Cyprus's
([below](#cyprus-cy-diimereyonta)); in Spain, the city of Madrid's, Navarra's,
the province of Castellón's and the city of Zaragoza's ([below](#spain-four-rotas)); in Italy,
Friuli Venezia Giulia's and the city of Florence's ([below](#italy-two-rotas)). The pages of on-duty pharmacies read
`directory.pharmacy_duty` ([public-site.md](./public-site.md#pharmacies-on-duty)).

```sh
bun run etl:duty                                   # every rota (ETL_DUTY_SOURCES narrows it)
bun run etl:duty --source cy-diimereyonta          # one rota
bun run etl:duty --dry-run                         # everything, then roll back
bun run etl:duty --approve=<run_id>                # accept the volume a blocked run reported
bun run etl:duty --as-of 2026-12-14                # count the window from that day (fixtures)
```

It stands apart from the imports on purpose:

- **Its own lock** (`DUTY_LOCK_KEY`, not `IMPORT_LOCK_KEY`): a refresh never
  waits for a weekly import nor makes one fail, and two refreshes never
  overlap (the second stops: "Another duty refresh is running").
- **Its own table**, `directory.pharmacy_duty` (migration `0058`). It writes no
  page, site or read model, so the pages' circuit breakers never count it.
- **Its own runs**: one `etl_runs` row per rota and refresh, source
  `duty-<rota>` (`duty-cy-diimereyonta`), which `directory.import_run_status()`
  and `/api/status/imports` list like an import's. About 24 rows a day per rota.
- **Its own cache tags** (below): never the sitemaps', never the `registry`
  tag (a refresh dates no page), never a restart of the cache warm-up, whose
  generation also ignores the duty's runs (`source NOT LIKE 'duty-%'`).

### The table

One row per slot: a pharmacy on duty from `starts_at` to `ends_at`
(`timestamptz`, the end excluded; `CHECK (ends_at > starts_at)`), of a `kind`
(`night`, `weekend`, `holiday`, `day`). `place_id` is the municipality or
community the slot is in (required: a slot that cannot be placed is not
stored); `practitioner_id` the pharmacy's page when one is found (`ON DELETE SET
NULL`), else null. `name`, `address` and `phone_public` are the rota's own, so a
pharmacy without a page still shows. `source_key` is the rota's key of the
pharmacy (its registration number in Cyprus), unique with `source` and
`starts_at`. `fetched_at` and `run_id` say which refresh wrote it. Indexes:
`(country, place_id, starts_at, ends_at)` for "on duty here now" and
`(practitioner_id, starts_at)` for a page.

`apercura_etl` holds `SELECT`, `INSERT` and `DELETE` on it (and its sequence);
`apercura_app` and `apercura_readonly` read it only (the app's default write
privileges are revoked: it has no business writing a rota).

### How a run goes

For each rota: fetch its files (a file that cannot be fetched or read fails the
run: no partial rota replaces a whole one), read the rows into slots that start
in the **window**, from the day before to fourteen days ahead in the rota's time
zone (`dutyWindow`, `DUTY_WINDOW_DAYS`); drop the slots of a pharmacy that
objected (`directory.suppressions`, as in the imports); match each slot to a
page and place it; guards; then **one transaction**: the rota's slots in the
window deleted and the new ones inserted (for a rota that only ever publishes a
day or two, `replaces: "days"`: only its slots on the days from the first to the
last its files give, within the window, so yesterday's and next week's stay;
`stats.replacedRange`), the slots that ended more than seven
days ago purged (`DUTY_RETENTION_DAYS`), and the cache tags of the places whose
slots changed queued. A blocked or failed run changes nothing: the slots stored
stay, and a page reading them shows yesterday's rota rather than none.

**Matching** (`buildDutyMatcher`), never a guess:

1. by the **official number** the rota gives, in the market's scheme
   (`CY-FARM` in Cyprus), among the active pages of the rota's kinds;
2. else by the **address** (`dutyAddressKey`: the street transliterated and
   reduced to its words and numbers; a rota may key it its own way,
   `addressKey`, as Spain's do) among the pages of the place the slot is
   in: one page there, it is the one; two or more, none (`ambiguous`).

A slot matched to no page keeps the place its town names, and its own name and
address. `stats.matching` counts each way (`id`, `address`, `ambiguous`,
`none`).

### Guards

`checkDutyFeed`, `DUTY_LIMITS`:

| Guard                    | Fails when                                             | Approvable |
| ------------------------ | ------------------------------------------------------ | ---------- |
| `duty.<rota>.quarantine` | more than 2% of the files' rows cannot be read         | no         |
| `duty.<rota>.placement`  | more than 5% of the window's slots name no known place | no         |
| `duty.<rota>.slots`      | no slot in the window (an empty or expired rota)       | no         |
| `duty.<rota>.volume`     | fewer than half the slots stored for the window        | yes        |

The refresh runs every hour, so only the volume may be approved: an approval
settles it for good (the next runs compare with what it stored), whereas a limit
an approval would have to lift every hour is no guard. `--approve=<run_id>`
accepts a blocked run of the same rota that read exactly the same files.

### Cache tags

`duty:<cc>` (`duty:cy`) and `duty:<cc>:<placeId>` for each place whose slots
changed and its district (`dutyCacheTag`), queued in the outbox with the run
and sent by `drainOutbox`. A refresh that changes nothing queues nothing. The
outbox counts no `duty:*` tag as a change of the directory, and the page cache
expires them at once (`revalidationProfile`): a rota a day stale misleads.

### Cyprus (`cy-diimereyonta`)

Verified on 13 December 2026 on the dataset page, its DCAT-AP description and
the five files themselves (read, never committed).

| Source                                                                           | Distribution                                                                                                                                                                                                                                                 | Licence, format, update                                                                                                                                                                                                     |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Κατάλογος Διημερευόντων Φαρμακείων (Pharmaceutical Services, Ministry of Health) | `https://www.data.gov.cy/el/dataset/katalogos-diimereyonton-farmakeion`; the five district CSVs (Λευκωσία, Λεμεσός, Λάρνακα, Αμμόχωστος, Πάφος) found by their titles in its DCAT-AP description (`https://www.data.gov.cy/el/dataset/817/dcat-ap-2.0/json`) | **CC BY 4.0**; UTF-8 CSV with a byte order mark, 72 to 280 kB a district, 3,850 rows in all; one season a file (1 October 2026 to 30 April 2027), every day; a new season comes under new file names, hence the DCAT lookup |

`ETL_DUTY_CY_DCAT_URL` overrides the description. The files are plain
downloads: no login, CAPTCHA or rate limit.

**Attribution** (`cyprus.registries`, printed on the data sources page):
"Κατάλογος Διημερευόντων Φαρμακείων: Φαρμακευτικές Υπηρεσίες, Υπουργείο Υγείας,
CC BY 4.0· με αλλαγές της Apercura".

**What is read.** The header is
`Date,Day,Reg. No.,Surmame,Name,Address,Additional Address Info,Muniuciplity /
Community,Pharmacy Tel. No.,House Tel. No.` (the typos are the source's).
Columns are mapped by header name, and only these: the date (`dd/mm/yy`,
`dd/mm/yyyy` in Paphos's file) and its Greek weekday, checked against each other
so a date read the wrong way round never passes; the registration number (ΑΜ,
the list of pharmacies' `S/N`); the address (at times on two lines); the
municipality or community; the pharmacy's telephone. **Never read**: the
pharmacist's surname and first name, the additional address line (landmarks,
at times people) and the **house telephone number**, personal data whose columns
are not even mapped, so no value of theirs is ever parsed, stored or logged. A
mobile number in the pharmacy's column is not kept either (`counters`). Blank
rows separate the months and are skipped. A row without a date, a matching
weekday, a registration number, an address or a town is quarantined; its sample
keeps the line and the reason only. A row given twice (same number, same date)
is one slot.

**Hours.** The rota names the pharmacies on duty each date, no hours: they are
the law's, the decree on pharmacies' opening hours (Κ.Δ.Π. 210/2022, as amended
by Κ.Δ.Π. 335/2024 and 51/2026; read from excerpts and the Ministry's page, the
official texts could not be fetched: to check against the Gazette). Winter runs
from 1 October to 30 April, summer from 1 May to 30 September (`cyDutySlot`,
`CY_DUTY_HOURS`, time zone Europe/Nicosia):

| Day           | On duty (winter) | On duty (summer) | Kind      |
| ------------- | ---------------- | ---------------- | --------- |
| Monday–Friday | 13:30–22:00      | 13:30–23:00      | `night`   |
| Saturday      | 13:30–22:00      | 13:30–23:00      | `weekend` |
| Sunday        | 08:00–22:00      | 08:00–23:00      | `weekend` |
| Holiday (1)   | 08:00–22:00      | not listed       | `holiday` |

(1) The fixed holidays of the Pharmacy Council's notice under Κ.Δ.Π. 210/2022,
335/2024 and 51/2026, para. 3(β), in force from 1 October 2026 to 30 April
2027, read on the Pharmaceutical Services' page of the rota
(<https://www.gov.cy/moh-phs/documents/diimereyonta-farmakeia/>, 2026-12-15):
1 and 28 October, 25 and 26 December, 1 and 6 January, 15 and 25 March and
1 April, on whatever weekday they fall (`CY_DUTY_HOLIDAYS`, applied only within
the notice's validity).

On Monday, Tuesday, Thursday and Friday the decree's duty is 13:30–15:00 and
18:30–22:00 (16:00 and 19:30–23:00 in summer); in between every pharmacy keeps
its ordinary afternoon hours, the one on duty too, so it is open without a
break. **Not modelled**: the night from closing time to 08:00, when the
pharmacist answers urgent prescriptions on their house telephone (not an
opening, and a number never read); the holidays the notice does not list
(moveable feasts such as Clean Monday or Easter) and those of the summer
notice, which no list was checked for, or of a notice not yet read: such a
weekday starts at 13:30 here, later than the pharmacy opens (an understatement,
never a pharmacy shown open when it is not).

**Places.** A slot is placed in its municipality or community by its town in its
district (`placeCyDutyTown`): the census name as `etl:cy` places a facility
without a postcode (`placeFacility`), else a town the rota writes its own way
(Nicosia's quarters Παλλουριώτισσα and Άγιος Ανδρέας, in the municipality of
Nicosia; Ορόκλινη, the census's Βορόκληνη (Ορόκληνη)), else the census name that
is the town and its district's genitive, exactly (`Σωτήρα` in Famagusta's
district is `Σωτήρα Αμμοχώστου`). A town naming two places (`Πολεμίδια`: Κάτω or
Πάνω) stays unplaced.

**Measured run** (13 December 2026, laptop, local PostGIS 17, a throwaway
database after a real `etl:cy`, as `apercura_etl`): 3,850 rows read, none
quarantined; 291 slots in the window (12 to 27 December); 254 matched to a page
by number, 11 by address, none ambiguous, 26 without a page placed by their
town, 1 unplaced (`Πολεμίδια`, 0.34%); 36 places; every slot with the pharmacy's
telephone. About 1.7 s, downloads (about 800 kB) included; the same files again
changed nothing and queued no tag.

### Spain: four rotas

Spain has no national rota: each Colegio Oficial de Farmacéuticos draws up its
own, and only a few are published as open data. Four are read, each verified on
13 December 2026 on its dataset page, its licence page and the files themselves
(read in a temporary directory, never committed). Their pages are REGCESS
centres (`ES-REGCESS`, the CCN) of the pharmacies' listing (`farmacias`), placed
in the IGN's municipalities; the market (`DUTY_MARKETS.ES`) lists the provinces
they cover (`departments`: 28, 31, 12, 50), and a province no rota covers has no
page of pharmacies on duty (404) nor any link to one.

| Rota (`--source`)       | Source and distribution                                                                                                                                                                                                                                                                                                 | Licence, format, update                                                                                                                                                                                 |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `es-madrid-guardias`    | Ayuntamiento de Madrid, "Farmacias de guardia" (`https://datos.madrid.es/dataset/214440-0-farmacias-guardia`; its source, the Colegio Oficial de Farmacéuticos de Madrid). The CSV of each year is found by its description ("Farmacias de guardia 2026") in the CKAN `package_show` (`ETL_DUTY_ES_MADRID_PACKAGE_URL`) | **CC BY 4.0** (the portal's conditions of use); UTF-8 CSV with a byte order mark, `;`, 3.0 MB, 25,679 rows: every day of the year, the city's districts; updated monthly                                |
| `es-navarra-guardias`   | Gobierno de Navarra, Departamento de Salud, "Farmacias de guardia" (`https://datosabiertos.navarra.es/dataset/farmacias-de-guardia`), its CSV found in the CKAN `package_show` (`ETL_DUTY_ES_NAVARRA_PACKAGE_URL`)                                                                                                      | **CC BY 4.0**; UTF-8 CSV with a byte order mark, 57 kB, 451 rows: two weeks (7 to 20 December 2026 when read), the whole Comunidad Foral                                                                |
| `es-castellon-guardias` | Diputación Provincial de Castelló/Castellón, "Ubicación y disponibilidad de las farmacias de guardia en la provincia de Castellón" (Opendatasoft, data of the Ilustre Colegio Oficial de Farmacéuticos de Castellón, ICOFCS); its JSON export (`ETL_DUTY_ES_CASTELLON_URL`)                                             | **CC BY 4.0** (the dataset's metadata, `license_url`); JSON, 13 kB, 36 records: today only, the whole province; updated daily                                                                           |
| `es-zaragoza-guardias`  | Ayuntamiento de Zaragoza, the API of its electronic office (`https://www.zaragoza.es/docs-api_sede/`): `/sede/servicio/farmacia.json?tipo=guardia&fecha=dd-mm-yyyy&fl=id,calle,telefonos,guardia`, one request per day of the window (`ETL_DUTY_ES_ZARAGOZA_URL`)                                                       | **Reuse authorised** by the city's general conditions of reuse (its legal notice: commercial and non-commercial reuse, citing the origin, never altering the meaning); JSON, 1 to 25 kB a day, any date |

The files are plain downloads, the API answers without a key: no login,
CAPTCHA or rate limit met.

**Attribution** (`spain.registries`, printed word for word on the pages and the
data sources page): "Fuente: Ayuntamiento de Madrid, Farmacias de guardia
(Colegio Oficial de Farmacéuticos de Madrid), CC BY 4.0; con cambios de
Apercura"; "Fuente: Gobierno de Navarra, Farmacias de guardia, CC BY 4.0; con
cambios de Apercura"; "Fuente: Diputación de Castellón, datos facilitados por el
Ilustre Colegio Oficial de Farmacéuticos de Castellón (ICOFCS), CC BY 4.0; con
cambios de Apercura"; "Origen de los datos: Ayuntamiento de Zaragoza" (the
wording of Zaragoza's conditions; its API gives no date of update, the page
prints when the rota was last read).

**What is read, and never.** Each file's columns or fields are mapped by name,
and only these; a pharmacist's name is in none of them, so it is never parsed,
stored or logged:

- **Madrid**: `Municipio`, `Fecha`, `Farmacia` (the Comunidad de Madrid's
  number of the pharmacy, `FARMACIA_NRO_SOE`), `Dirección`, `Duración`,
  `Teléfono`. Not read: `Barrio`.
- **Navarra**: `fecha`, `desde`, `hasta`, `localidad`, `direccion`,
  `cod_Farmacia` (the regional code, `F00028`), `telefono`. **Never read**:
  `farmacia`, the pharmacist's name; `grupo` (the duty zone).
- **Castellón**: `horario` (the date and a sentence of hours), `direccion`,
  `poblacion`, `codpostal`, `telefono`. **Never read**: `farmacia`, the
  pharmacist's name; `horariofin` (a countdown), `coordenadas`.
- **Zaragoza**: asks for `id` (the city's), `calle`, `telefonos` and `guardia`
  (its date and hours) only. **Never asked for**: `title`, which names some
  pharmacies after their pharmacist, nor the e-mail, web site and descriptions.

A mobile number (6 or 7), more often a person's line than a pharmacy's, is never
kept; of two numbers, the first (`esDutyPhone`, `counters`). A row without a
date, a number or code, an address, a town or hours it can read is quarantined;
its sample keeps the number, the code or the town only.

**Hours**, all from the data itself (`Europe/Madrid`), never a rule of thumb:
Madrid's `SERVICIO DIURNO (09:30-23:00 H)` or `SERVICIO 24 HORAS (09:30-09:30 H
DÍA SIGUIENTE)`; Navarra's whole hours `desde`–`hasta` (`21` to `9`: the next
morning); Castellón's and Zaragoza's sentences, every `de … a …` they hold
(`esDutyHoursText`): `De 9 mañana a 22:00 h.`, `De 21:00 h a 9:00 h. del día
siguiente.`, `Abiertas de 9:15 h. a 13:45 h. y de 17:00 h. a 21:30 h. noche`
(two slots); on Saturdays Zaragoza adds the pharmacies open in the morning, `de
9:30 a 13:30 horas (en Junio de 9:15 a 13:45 horas)`, the bracket's hours in
June only. An end at or before the start is the next day's. The kind
(`dutyKindOf`): `weekend` on Saturday and Sunday, else `night` when the duty runs
past 20:00, else `day`.

**What a refresh replaces.** Madrid's file holds the whole year: its slots in
the window are replaced. Navarra (two weeks), Castellón (today) and Zaragoza
(asked day by day) give some days only: `replaces: "days"`, the days their
files give.

**Matching** (`esDutyStreetKey`, the `addressKey` of the four): the street's
words without its type of way, abbreviated or not (`CL`, `Avda.`, `Pl`, `Bº`),
nor its particles, sorted, then the house number, the first after the comma
(`CL BLANCA DE CASTILLA,  11` and `Calle de Blanca de Castilla, 11` meet;
`Calle SAN LUIS, Nº 2 BAJO A 6-7` meets `Calle San Luis, 2`); an address
without a number (`S/N`) is never compared. Madrid's pharmacy number is the
Comunidad's, whose list of pharmacies (`es-madrid-farmacias`, CC BY 4.0, which
`etl:es` reads already) gives each one's CCN: only those two columns
(`FARMACIA_NRO_SOE`, `CODIGO_NACIONAL_CCN`) are read, never its holders'
names. The others are matched by their address in their municipality, never by
a looser match: a rota that writes a street another way than REGCESS (a
Valencian name, a shorter one) leaves the slot without a page, shown with the
rota's own address.

**Places.** Madrid's and Zaragoza's are their city (INE `28079`, `50297`).
Navarra's: the municipality of SITNA's list of pharmacies (`es-navarra-farmacias`,
its `IDFARMACIA` and `CMUNICIPIO` only), else the town. Castellón's: the town.
A town is the one municipality of its province whose name, or a name of its
bilingual pair, is the town's (`placeEsDutyTown`: `Pamplona / Iruña`, `Alcora
(l')`), else an alias read on the rotas (`ES_NAVARRA_DUTY_TOWNS`: Mutilva, a
council of Aranguren; `ES_CASTELLON_DUTY_TOWNS`: `Castellón` and `Grao de
Castellón` for Castelló de la Plana, `Grao de Moncofa`, `Villafamés`); none or
two, unplaced.

**Measured run** (13 December 2026, laptop, local PostGIS 17, a throwaway
database after a real `etl:es --sources regcess-e --point-lists
es-madrid-farmacias,es-navarra-farmacias`, as `apercura_etl`, window 12 to 27
December):

| Rota      | Rows read | Slots in the window | By number | By address | No page | Quarantined, unplaced    | Time   |
| --------- | --------- | ------------------- | --------- | ---------- | ------- | ------------------------ | ------ |
| Madrid    | 25,679    | 1,116               | 1,116     | 0          | 0       | 0, 0                     | 13.8 s |
| Navarra   | 451       | 296                 | 0         | 248        | 48      | 0, 0                     | 4.0 s  |
| Castellón | 36        | 36                  | 0         | 24         | 12      | 0, 0                     | 0.8 s  |
| Zaragoza  | 352       | 407                 | 0         | 265        | 142     | 2 (no address, 0.57%), 0 | 2.9 s  |

No guard failed, none ambiguous; the same files again changed nothing and
queued no tag. Madrid's time is mostly its 3.0 MB download.

### Italy: two rotas

Italy publishes no national rota as open data, and few regions or cities
publish theirs. Two are read, each
verified on 13 December 2026 on its dataset page, its licence and the answer
itself (read in a temporary directory, never committed). Their pages are the
ministry's pharmacies (`IT-FARM`, its `cod_farmacia`) of the pharmacies' listing
(`farmacie`), placed in ISTAT's municipalities; the market (`DUTY_MARKETS.IT`)
lists the supra-municipal units they cover (`departments`: 030, 031, 032 and 093
for Friuli Venezia Giulia, 248 for the metropolitan city of Florence), and any
other province has no page of pharmacies on duty (404) nor any link to one.

| Rota (`--source`)           | Source and distribution                                                                                                                                                                                                                                               | Licence, format, update                                                                                                                                     |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `it-fvg-farmacie-turno`     | Regione Autonoma Friuli Venezia Giulia, Direzione Centrale Salute, Politiche Sociali e Disabilità, "Farmacie" (`https://www.dati.friuliveneziagiulia.it/Salute/Farmacie/jbxd-m6xe`), read through the portal's API, `resource/jbxd-m6xe.json` (`ETL_DUTY_IT_FVG_URL`) | **IODL 2.0** (the dataset's metadata); JSON, 226 kB, 417 rows: every pharmacy of the region with its opening periods of today and tomorrow                  |
| `it-firenze-turni-farmacie` | Comune di Firenze, Direzione Servizi Sociali, "Turni Farmacie" (`https://dati.toscana.it/dataset/cac33ab9-7331-4ecc-a365-712e6913da08`), its GeoJSON distribution (`ETL_DUTY_IT_FIRENZE_URL`)                                                                         | **CC BY 4.0** (the dataset's metadata); GeoJSON, 4.6 kB, 12 points: the city's pharmacies on duty today ("estrazione giornaliera dei turni"); updated daily |

Both are plain downloads, without a key: no login, CAPTCHA or rate limit met.

**Not read: South Tyrol.** The Province of Bolzano's "Webservice der
Südtiroler Turnusapotheken" (`https://data.civis.bz.it/dataset/farmacie-di-turno-dell-alto-adige1`,
CC0) has open metadata, but its service
(`daten.buergernetz.bz.it/services/pharmacy/v1/json`, `/csv`) timed out or
answered `504` after 60 seconds, every time it was tried on 13 December 2026. A rota
that cannot be read is not added; the province (021) has no page of pharmacies
on duty.

**Attribution** (`italy.registries`, printed word for word on the pages and the
data sources page): "Fonte: Regione Autonoma Friuli Venezia Giulia, Direzione
Centrale Salute, Politiche Sociali e Disabilità, Farmacie, IODL 2.0"; "Fonte:
Comune di Firenze, Direzione Servizi Sociali, Turni Farmacie, CC BY 4.0; con
modifiche di Apercura". Neither gives a date of update: the page prints when
the rota was last read.

**What is read, and never.** Each answer's fields are mapped by name, and only
these; a slot is named after where the pharmacy is (`Farmacia Via Roma 17,
Udine`):

- **Friuli Venezia Giulia**: `id` (the region's id of the pharmacy, not the
  ministry's code), `idcomune` (the municipality's ISTAT code), `comune`,
  `indirizzo`, `telefono`, and each period, `orari_<n>_da`, `orari_<n>_a`,
  `orari_<n>_tipo`. **Never read**: `insegna` and `ragionesociale`, the sign and
  the company name, which name some pharmacies after their pharmacist; `ass`
  (the health authority) and the coordinates.
- **Florence**: `VIA`, `NCIVICO` (Florence's red numbers, `79R`),
  `ESPONENTECIV`, `DATA_VALIDITA` (`13-12-2026`), `ORARIO_TURNO`. **Never
  read**: `DENOMINAZIONE`, the name, which may be the pharmacist's, and the
  point. The extraction gives no telephone.

A mobile number (`3…`) is never kept, nor one that is no Italian number; of two,
the first (`itDutyPhone`, `counters`). A row without hours it can read, an id,
a municipality or an address is quarantined; its sample keeps the id or the
street only.

**Hours**, all from the data itself (`Europe/Rome`), never a rule of thumb.
Friuli Venezia Giulia: only the periods whose `tipo` is `turno` are slots (a
pharmacy's `normale` periods are its own hours, and a pharmacy with no `turno`
period is skipped, `not on duty`); their local times, a day's end written
`23:59` read as midnight, and periods that follow each other (`19:30` to
`23:59`, then `00:00` to `08:30`) made one, up to 48 hours (`itFvgDutyPeriods`).
Florence: `ORARIO_TURNO`, `9.00/20.00`, several such separated by `-` or `;`,
or `H24`, the whole day; an end at or before its start is the next day's
(`itFirenzeDutyHours`). The kind (`dutyKindOf`), as in Spain.

**What a refresh replaces.** Both give some days only (the region today and
tomorrow, Florence today): `replaces: "days"`, the days their answers give.

**Matching** (`itDutyStreetKey`, the `addressKey` of the two): neither gives the
ministry's code, so a pharmacy is matched by its address in its municipality,
never by a looser match: the street's words without its type of way or its
particles (`streetKey`, the key `etl:it` matches regional lists by), sorted, then the
first house number without its letter or Florence's red `R` (`Via della Prova
17R` and `VIA PROVA 17` meet); what follows the number, a hamlet or the town
(`Viale Capricorno 10 - Grado (Pineta)`, `Via Martiri Garibaldini, 3, Caneva di
Sacile`), is dropped on both sides. A street written another way than the
ministry's (an abbreviated first name, another number) leaves the slot without
a page, shown with the rota's own address.

**Places.** Friuli Venezia Giulia's: the municipality of `idcomune`, padded to
ISTAT's six digits, among the region's four units. Florence's: the city (ISTAT
`048017`).

**Measured run** (13 December 2026, a Sunday, laptop, local PostGIS 17, a
throwaway database after a real `etl:it --sources farmacie,toscana-farmacie`
(20,782 pharmacies), as `apercura_etl`, window 12 to 27 December):

| Rota                  | Rows read | Slots in the window | By number | By address | No page | Quarantined, unplaced | Time  |
| --------------------- | --------- | ------------------- | --------- | ---------- | ------- | --------------------- | ----- |
| Friuli Venezia Giulia | 417       | 101                 | 0         | 83         | 18      | 0, 0                  | 1.1 s |
| Florence              | 12        | 12                  | 0         | 10         | 2       | 0, 0                  | 0.9 s |

No guard failed, none ambiguous; the region's answer had 366 pharmacies not on
duty and one mobile number, dropped. The same answers again changed nothing
and queued no tag (the volume guard: 101 and 12 slots against as many stored).

### Schedule and monitoring

The scheduler runs `etl:duty $ETL_DUTY_SCHEDULE_ARGS` every hour at minute 17
(`docker/crontab`); `ETL_DUTY=false` turns it off. Exit codes: `1` a rota failed
(a file could not be fetched or read), `2` a rota was blocked by a guard; either
way the slots stored stay. A rota whose season has ended blocks on
`duty.<rota>.slots` until the next season's files appear: alert on a blocked
duty run that lasts more than a few hours.

```sql
-- The last refreshes: status, window, counts, matching, quarantine, what changed.
SELECT id, status, finished_at, scope -> 'window' AS window, stats -> 'slots' AS slots,
	stats -> 'matching' AS matching, stats -> 'quarantine' -> 'byReason' AS quarantine,
	stats -> 'replaced' AS replaced, stats -> 'sourceErrors' AS errors
FROM directory.etl_runs WHERE source LIKE 'duty-%' ORDER BY id DESC LIMIT 5;

-- On duty now, per place.
SELECT p.name AS place, d.name, d.phone_public, d.starts_at, d.ends_at
FROM directory.pharmacy_duty d JOIN directory.places p ON p.id = d.place_id
WHERE d.country = 'CY' AND now() >= d.starts_at AND now() < d.ends_at ORDER BY p.name;
```

`/api/status/imports` (`directory.import_run_status()`) lists
`duty-cy-diimereyonta` and each Spanish and Italian rota's (`duty-es-madrid-guardias`,
`duty-it-fvg-farmacie-turno`…) with
its status, last success and failed guards.

### Local development

```sh
bun run etl:cy --source-dir packages/etl/fixtures/cy --offline                         # places and pages
bun run etl:duty --source cy-diimereyonta --source-dir packages/etl/fixtures/cy --offline --as-of 2026-12-14
bun run etl:es --source-dir packages/etl/fixtures/es --offline
bun run etl:duty --source es-madrid-guardias --source-dir packages/etl/fixtures/es --offline --as-of 2026-12-14
bun run etl:it --source-dir packages/etl/fixtures/it --offline
bun run etl:duty --source it-firenze-turni-farmacie --source-dir packages/etl/fixtures/it --offline --as-of 2026-12-14
```

`packages/etl/fixtures/cy/diimereyonta-<district>.csv` are **synthetic** files
in the rota's exact format (the real header, a byte order mark, `dd/mm/yyyy` in
Paphos's file, blank rows between the months, a made-up pharmacist, landmark and
house telephone on every row), generated with the other Cypriot fixtures by
`packages/etl/fixtures/generate-cy.ts`: 1 December 2026 to 15 January 2027, two
pharmacies a day in Nicosia and one elsewhere, taken from the synthetic list of
pharmacies (so they match its pages), an address on two lines, the second
pharmacist of a pharmacy matched by address, a mobile number, a pharmacy the list
does not hold, and a row given twice. They are read `--as-of 2026-12-14` (96
slots). Never commit real rows. CI dry-runs them after the Cypriot dry run and
imports them for the end-to-end tests. `test/duty-integration.test.ts` runs as
`apercura_etl` (`?role=apercura_etl`): a dry run, the window stored and matched
(nothing of the pharmacist stored or logged), idempotence, an atomic replace, an
empty window and an unreadable file blocked or failed with the slots kept, the
volume guard and `--approve`, the purge, the import status, and the locks.

Spain's synthetic rotas are written with the other Spanish fixtures by
`packages/etl/fixtures/generate-es.ts`, in their exact formats, with a made-up
pharmacist in every column or field never read: `madrid-guardias-2026.csv`
(December 2026: the anchor pharmacy by the Comunidad's number every day, another
by its address on 24-hour duty every other day, a pharmacy no page is at with a
mobile number; 40 slots `--as-of 2026-12-14`), `navarra-guardias.csv` (7 to 20
December: a pharmacy of SITNA's fixture list, one in Mutilva, one in a town
nowhere), `castellon-guardias.json` (14 December) and
`zaragoza-guardias-2026-12-14.json`, `…-19.json` (a Monday; a Saturday with a
pharmacy open in the morning). The fixture's places hold Madrid but no
municipality of the other three: CI imports and dry-runs Madrid's only, and
`src/duty/es.test.ts` and `test/duty-es-integration.test.ts` (which adds their
municipalities, as `apercura_etl`) read the four.

Italy's synthetic rotas are written with the other Italian fixtures by
`packages/etl/fixtures/generate-it.ts`, in their exact formats, with a made-up
pharmacist in the fields never read: `fvg-farmacie.json` (14 and 15 December
2026: a night in Udine from 19:30 to 23:59 then 00:00 to 08:30, one slot, its
address followed by a hamlet; a lunchtime duty in Trieste with a mobile number;
a pharmacy of Gorizia with its normal hours only) and
`firenze-turni-farmacie.geojson` (14 December: a pharmacy of the fixture's
list by its address, `H24`; two pages at one address, never matched; a street
no page is in). The fixture's places hold Florence but no municipality of Friuli
Venezia Giulia: CI imports and dry-runs Florence's only, and `src/duty/it.test.ts`
and `test/duty-it-integration.test.ts` (which adds three of its municipalities,
as `apercura_etl`) read the two.

## Austria

`etl:at` builds Austria's directory (`/at`) from the open data of three Länder
(issue #107, [ADR 0002](./adr/0002-multi-country.md#austria-at)). Everything
above about roles, ownership, the outbox and `--approve` applies; this section
says what differs.

```sh
bun run etl:places --country at           # once (etl:at does it on its first run), then yearly
bun run etl:at                            # weekly (Vienna, Styria, Salzburg)
bun run etl:at --sources wien,stmk        # some lists only
bun run etl:at --dry-run                  # everything, then roll back
bun run etl:at --approve=<run_id>         # accept what a blocked run reported
```

### Sources

Verified on 25 November 2026 on data.gv.at, each publisher's catalogue and its
terms of use. All are under **CC BY 4.0**; the attribution each publisher asks
for is printed word for word on the data sources page (`/at/daten`) and kept in
`austria.registries` (`packages/core/src/country/at.ts`).

| List (`--sources`)             | Distribution                                                                                                                                                                                      | Format, update                                                                                                      | Attribution                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Vienna (`wien`)                | `https://data.wien.gv.at/daten/geo?service=WFS&request=GetFeature&version=1.1.0&typeName=ogdwien:ARZTOGD&srsName=EPSG:4326&outputFormat=json`                                                     | GeoJSON, WGS 84, daily ("die Daten stammen von der Ärztekammer für Wien", geocoded to the address)                  | `Datenquelle: Stadt Wien – data.wien.gv.at`                       |
| Styria (`stmk`)                | `https://service.stmk.gv.at/ogd/OGD_Data_ABT17/geoinformation/Niedergelassene_Aerzte.zip`                                                                                                         | point shapefile in a ZIP, ETRS89 degrees; modified 31 October 2026, file of 21 November 2026                        | `Datenquelle: CC-BY-4.0: Land Steiermark - data.steiermark.gv.at` |
| Salzburg (`sbg`)               | `https://www.salzburg.gv.at/ogd/8bd69af0-d42a-4777-beb6-1e8e87145a23/Aerzte.json`                                                                                                                 | ArcGIS JSON, EPSG:31258; "nach Bedarf", modified 12 June 2026 (list of the Ärztekammer für Salzburg)                | `Datenquelle: Land Salzburg – data.salzburg.gv.at`                |
| Salzburg dentists (`sbg-zahn`) | `https://www.salzburg.gv.at/ogd/90dd469f-9c41-49c4-aa86-cdf02ebaa1e0/Zahnaerzte.json`                                                                                                             | ArcGIS JSON, EPSG:31258; "nach Bedarf", modified 12 June 2026 (list of the Zahnärztekammer)                         | `Datenquelle: Land Salzburg – data.salzburg.gv.at`                |
| Places                         | `https://www.statistik.gv.at/gs-open/GEODATA/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=GEODATA:STATISTIK_AUSTRIA_GEM_MP_20260101&outputFormat=application/json&srsName=EPSG:4326` | GeoJSON, the population-weighted centre of each Gemeinde ("Gemeinden – Schwerpunkte"), boundaries of 1 January 2026 | `Datenquelle: Statistik Austria - data.statistik.gv.at`           |

The URLs can be overridden with `ETL_AT_WIEN_URL`, `ETL_AT_STMK_URL`,
`ETL_AT_SBG_URL`, `ETL_AT_SBG_ZAHN_URL` and `ETL_AT_PLACES_URL` (next year's
boundaries: `…GEM_MP_20270101…`). The places import also reads Statistik
Austria's Gemeindeliste with postcodes
(`https://www.statistik.at/verzeichnis/reglisten/gemliste_knz.csv`, CC BY 4.0,
`ETL_AT_POSTCODES_URL`; `gemliste_knz.csv` in `--source-dir`, optional there):
each Gemeinde keeps the postcodes used in it (`directory.places.postcodes`). Every other candidate (the other six Länder,
the chambers, the social insurance) and why it is not imported:
[`docs/data-requests/at.md`](./data-requests/at.md).

### Identifiers and deduplication

No Austrian list publishes a national number, so each list is its own
identifier scheme (`directory.practitioners.id_scheme`), with a letter in the
page URL (`/at/arzt/{vorname-nachname}-{letter}{number}`):

| Scheme    | URL  | Key                                                                                                                                                     |
| --------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AT-WIEN` | `w`  | The doctor number in the chamber's practice links (`https://praxisplan.at/{doctor}/{name}/ordination/{practice}`): one number, one name across the file |
| `AT-STMK` | `st` | `ARZTNR`, the doctor number of the Styrian list                                                                                                         |
| `AT-SBG`  | `sb` | Derived: FNV-1a of the normalized family name, first name and gender, folded to 9 digits (`atNameKey`)                                                  |
| `AT-SBGZ` | `sz` | Derived the same way from the dentist's name (the list has no gender)                                                                                   |

Within a list, every row of one key (several practices, several specialties)
is one practitioner with one site per practice and one activity per practice.
A Salzburg name change gives a new key, so a new page (the old one is removed
after two runs, as an absence); two different names that would derive one key
are counted in `stats.taxonomy.keyCollisions` and the second one is left out.
Two Salzburg doctors with the same names and gender would be merged into one
page: none in the list of June 2026 (1,276 distinct people for 1,523 rows).

Names and titles. Vienna's list writes the whole name in one field, given name
first (`splitFullName`); Styria's and the Salzburg doctors' lists have one field
per part. The Salzburg dentists' list writes it in one field **surname first**
("DDr. Latscher Stephan"), with a few rows given name first ("DDr. Johannes
Hubner"): `splitSurnameFirst` reads a name whose first word is a known given
name (`AT_GIVEN_NAMES`) and whose last is not as given name first, every other
one as surname first (330 of 345 people in the list of June 2026). The
dentist's key is still derived from the name as first read (the last word as
family name), so reading the names right kept every page. A title of two or
more doctorates ("DDr.", "Dr. Dr.", "DDDr.") prints "DDr." (`taxonomy.title.DDR`):
Vienna 130, Styria 60, Salzburg doctors 22 and dentists 49 people on the files
of 1 December 2026.

Across lists there is no merge: a doctor who practises in Vienna and in Styria
has two pages, one per list. The lists share no identifier, and names alone
are not enough to say two rows are one person.

### Places and precision

The lists ship address-level coordinates, so **nothing is geocoded** and no
geocoder is called: Vienna's points are geocoded by the city from the chamber's
addresses, Styria's carry the address register code (`ADRCODE`), Salzburg's
the address code (`ADRCD`) and EPSG:31258 points that PostGIS transforms to
WGS 84. A site is stored with `geo_source = 'source'` and `geo_precision =
'address'`; a site without a point would take its Gemeinde's centre
(`centroid`, `city`): none in the files of November 2026.

Places (`directory.places`, `country = 'AT'`): the nine Bundesländer are
departments (`/at/allgemeinmedizin/steiermark`), each Gemeinde a commune of its
Bundesland (`/at/allgemeinmedizin/steiermark/graz`), the Gemeinde Wien (90001)
a commune whose 23 districts are arrondissements
(`/at/allgemeinmedizin/wien/alsergrund`); like Paris, Vienna's city page is its
Bundesland's. A practice is placed:

1. in Vienna, by the district its address starts with (`09., …` → 1090,
   Wien-Alsergrund);
2. elsewhere, in the only Gemeinde of its Bundesland named like its town
   (`Graz`), unless the address's postcode is not one of that Gemeinde's and
   the practice's point lies more than 5 km from its centre: the town name is
   then the slip (`Stadtplatz 10, 5550 Bischofshofen` at a point in Radstadt,
   #289; counted in `townOverruled`). A town name contradicted by only one of
   the two (a postcode typo, a point off its address) still wins;
3. else in the Gemeinde of its Bundesland whose centre is nearest to the
   practice (a postal town that is not a Gemeinde, `Feldkirchen` →
   Feldkirchen bei Graz).

Checked on the Styrian list of November 2026: 3,623 practices by name, 460 by
the nearest centre, of which 8 land in a neighbouring Gemeinde of the one the
postcode would give (border cases). Less than 2% of practices without a place
blocks the run (`at.places`, approvable).

### Guards

Per list, before the merge (`AT_LIMITS` in `src/guards.ts`):

- the file is between 1 KB and 100 MB, parses (JSON, ZIP, shapefile) and
  matches its schema (`zod`); otherwise the list is **left out** of the run;
- at most 1% of its records quarantined, and at least a floor of rows (Vienna
  1,000, Styria 500, Salzburg 300, dentists 50): otherwise left out (never
  approvable: a broken file, not an unusual one);
- at most 5% more or fewer people and 15% more or fewer bytes than the last
  successful run that loaded the list: otherwise the run is **blocked**
  (approvable with `--approve`).

A list left out keeps all its rows: its people are neither updated nor counted
missing, and the command exits with code **3** (`stats.sourceErrors` says
why); the other lists are imported. After the merge, the circuit breakers and
the orphan check of France apply to Austria's own pages only
(`refresh_practitioner_pages(run, NULL, 'AT')`).

Records skipped on purpose (`stats.sources.{list}.skipped`): Styrian rows
without a street or postcode (18 in November 2026).

### Specialties

`FACH` labels are read by `atSpecialtyCodeOf` (`packages/core/src/taxonomy/at.ts`):
the Styrian `AM - `/`FA - ` prefixes are dropped, `u.` reads `und`, known
typos are corrected, and each label becomes a specialty code
(`innere-medizin-und-kardiologie`) mapped to a German listing slug
(`kardiologie`). "Approbierte Ärztin/Approbierter Arzt" and "unbekannt" are
listed under `aerzte`, dentists under `zahnaerzte`. An unknown label is listed
under `aerzte` and reported (`stats.taxonomy.unknownSpecialties`, and a
"Taxonomy alert" line): add it to the taxonomy.

A doctor holding general practice and another specialty (one row per
specialty) gets one listing, `primaryAtSpecialty`; every specialty stays a
qualification of the page. No list publishes the social-insurance contract
(Kassenvertrag), so the listing reads what each list does say:

- **Vienna** numbers each specialty's practice (`ordination/{n}` in the
  chamber's link, a number per specialty even at one address) in the chamber's
  order of the doctor's practices, a contracted practice first. The doctor is
  a general practitioner when general practice is at the first one, else the
  specialist.
- **Styria and Salzburg** give a doctor's rows in the alphabetical order of
  their specialties, which says nothing (`Allgemein…` sorts first; Salzburg's
  `Kategorie` restates the row's `Fach`, Styria's `AM - `/`FA - ` prefix is
  the same on all of a doctor's rows). The doctor is a general practitioner
  when they hold the family-medicine title (Allgemein-/Allgemeinmedizin und
  Familienmedizin), granted since 2025 only to doctors with 24 months of work
  in primary care, six of them in the last two years (§ 262 ÄrzteG 1998), or
  when one of their practices lists general practice only and none lists the
  other specialty only (a GP of Mittersill's primary care unit who is a
  psychiatrist in Wals-Siezenheim, #289: the only Salzburg doctor this moves,
  none in Styria, on the files of 1 December 2026); else the specialist.

The page shows a practice of the specialty it is listed under: when a doctor's
practices name different specialties, the merge marks the first practice of
the listed one as the main place (`role_code = 'main'`, `MAIN_ROLE`), which
wins the primary activity (848 Vienna doctors and 4 Salzburg doctors on the
files of 1 December 2026).

Measured on the files downloaded on 30 November 2026, against the former rule (the
specialist always): Vienna 110 of 554 such doctors move to `allgemeinmedizin`,
Styria 122 of 721, Salzburg 0 of 73 (its list of June 2026 has no
family-medicine title). On a sample of 85 Vienna doctors checked against the
chamber's practice pages, every contract at a specialty practice was at the
first one, so it never moves a contracted specialist.

Styria and Salzburg publish no phone number (no field carries one); Vienna's
`TELEFON` is imported.

### Schedule and monitoring

The scheduler runs `etl:at $ETL_AT_SCHEDULE_ARGS` every Monday at 05:30 UTC,
after France's import (`docker/crontab`; one advisory lock for both). Alert on
exit codes 1 (failed), 2 (blocked) and 3 (a list left out), and on the import
age, per market and per list:

```sql
-- Days since each market's last successful import (alert above 9).
SELECT source AS market, max(finished_at) AS last_success,
	extract(day FROM now() - max(finished_at))::integer AS age_days
FROM directory.etl_runs
WHERE status IN ('succeeded', 'skipped') AND source IN ('fr', 'at', 'gb')
GROUP BY source;

-- Days since each Austrian list was last loaded (alert above 9).
SELECT list, max(r.finished_at) AS last_loaded,
	extract(day FROM now() - max(r.finished_at))::integer AS age_days
FROM directory.etl_runs r
CROSS JOIN LATERAL jsonb_object_keys(r.stats -> 'sources') AS list
WHERE r.source = 'at' AND r.status = 'succeeded'
	AND NOT coalesce(r.stats -> 'sourceErrors' ? list, false)
GROUP BY list;
```

A `skipped` run (lists unchanged) counts as fresh for the market; a list whose
publisher stops updating it shows in the second query only once its file
changes again, so also watch `etl_runs.files.{list}.lastModified`.

### Measured run (files of 21–25 November 2026)

Laptop, local PostGIS 17 under emulation, first run on an empty database:

|               |                                                                             |
| ------------- | --------------------------------------------------------------------------- |
| Duration      | 13 s (places 0.4 s, read models 5 s), rerun with `--force`: 0 changes       |
| Practitioners | 10,377: Vienna 6,100, Styria 2,656, Salzburg 1,276 doctors and 345 dentists |
| Practices     | 12,384, all located at the address and placed                               |
| Listing pages | 2,175, of which 896 indexable (46 country-wide)                             |
| Quarantined   | 0                                                                           |

### Measured dry run of the care lists (2 December 2026, #327)

On a database holding an import of the same Destatis, Thuringian and Brandenburg
files by the code before #327 (4,778 pages), with the live lists:

|           |                                                                                                                                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lines     | apo-be 702 (702), pfl-nw 2,388 (2,212 homes; 176 at another entry's address), pfl-be 262 (262), hos-be 21 (21), pfl-bb 1,557 (347; 342 day care, 814 ambulant, 54 hospitals), pfl-hh 132 (131: one duplicate), pfl-th 331 (331), hos-th 145 (50) |
| Kinds     | care homes 3,283 · hospices 71 · pharmacies 1,691 (702 more) · hospitals, clinics as before: 8,834 facilities                                                                                                                                    |
| Placement | 8,831 of 8,834 sites in their Gemeinde (44 by postcode); 3 Brandenburg homes unplaced; 139 of NRW's numbers shared by more than three homes left out                                                                                             |
| Breakers  | +4,056 pages, 0 of 4,778 changed, 0 unpublished, no orphan; 1,354 indexable listing pages (928 before)                                                                                                                                           |

### Local development

```sh
bun run etl:at --source-dir packages/etl/fixtures/at --offline   # synthetic data
bun run --cwd packages/etl fixtures:at                           # regenerate the fixtures
```

`packages/etl/fixtures/at` holds **synthetic** files in the exact formats of
the four lists and of the Gemeinde layer (a few real Gemeinde codes and names
with approximate centres), generated by `packages/etl/fixtures/generate-at.ts`:
made-up names, streets that do not exist, phone numbers whose subscriber part
starts with 0 (never assigned in Austria), doctor numbers far above the real
lists'. Never commit real rows. `test/at-integration.test.ts` imports them
next to the French fixtures: France untouched, idempotence, places, read
models, a list left out, absences, objections, the breaker and `--approve`.

## United Kingdom

`etl:gb` builds the UK's directory (`/gb`) from the NHS organisation data of
the four nations and the care regulators' registers (issues #125 and #325,
[ADR 0002](./adr/0002-multi-country.md#united-kingdom-gb)).
Everything above about roles, ownership, the outbox and `--approve` applies, and
the per-list behaviour is Austria's; this section says what differs.

```sh
bun run etl:places --country gb           # once (etl:gb does it on its first run), then yearly
bun run etl:gb                            # weekly (England, Wales, Scotland, Northern Ireland)
bun run etl:gb --sources ods-gp,ods-branches   # some lists only
bun run etl:gb --dry-run                  # everything, then roll back
bun run etl:gb --approve=<run_id>         # accept what a blocked run reported
```

The UK pages list **practices and services, not people**: GP practices, dental
practices, pharmacies and opticians, and care homes, hospitals, hospices and
urgent care centres. The Open Government Licence (OGL v3.0) under which every
source is published "does not cover personal data", and the registers of
individual clinicians (GMC, GDC, NMC) are not open data
([`docs/data-requests/gb.md`](./data-requests/gb.md)); the care regulators'
registered managers and providers, who can be individuals, are never read.

### Sources

Verified on 25 November 2026 on each publisher's portal (ODS Data Search and
Export, opendata.nhs.scot, OpenDataNI, the OS Downloads API, the ONS Open
Geography portal). All are under the **Open Government Licence v3.0**; the
attribution statement of each is printed word for word on the data sources page
(`/gb/data`) and kept in `unitedKingdom.registries`
(`packages/core/src/country/gb.ts`).

| List (`--sources`)                       | Distribution                                                                                                                                                                       | Format, update                                                                                                                                                                |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| England and Wales GP (`ods-gp`)          | `https://www.odsdatasearchandexport.nhs.uk/api/getReport?report=epraccur`                                                                                                          | headerless CSV, 27 columns; "refreshed at 2am each night"; GP practices are the active rows with role `RO76` in column 26                                                     |
| Branch surgeries (`ods-branches`)        | `…getReport?report=ebranchs`                                                                                                                                                       | same layout; the parent practice's code in column 15; open branches only (no close date)                                                                                      |
| England and Wales dental (`ods-dent`)    | `…getReport?report=egdpprac`                                                                                                                                                       | same layout; NHS Dental Services sends ODS monthly extracts                                                                                                                   |
| England and Wales pharmacy (`ods-pharm`) | `…getReport?report=edispensary`                                                                                                                                                    | same layout; primary role `RO182` (pharmacy), `RO94` (appliance contractor) left out                                                                                          |
| Scotland GP (`phs-gp`)                   | latest CSV of `https://www.opendata.nhs.scot/api/3/action/package_show?id=gp-practice-contact-details-and-list-sizes`                                                              | CSV with a header, quarterly ("GP Practices and List sizes October 2026")                                                                                                     |
| Scotland dental (`phs-dent`)             | latest CSV of `…package_show?id=dental-practices-and-patient-registrations` named "Dental Practices …"                                                                             | CSV with a header, quarterly ("Dental Practices March 2026"); `CA` is the council area (ONS `S12` code)                                                                       |
| Scotland pharmacy (`phs-pharm`)          | latest CSV of `…package_show?id=dispenser-location-contact-details`                                                                                                                | CSV with a header, monthly ("Dispenser Details - August 2026"); `NA` for an empty line                                                                                        |
| Northern Ireland GP (`bso-gp`)           | latest CSV of `https://admin.opendatani.gov.uk/api/3/action/package_show?id=gp-practice-list-sizes` named "… Reference File …"                                                     | CSV with a header, quarterly ("GP Practice Reference File - July 2026"); `PracticeName` is the partners' names, never used                                                    |
| Northern Ireland dental (`bso-dent`)     | latest CSV of `…package_show?id=general-dental-services-statistics` named "… Surgery List …"                                                                                       | CSV with a header, quarterly ("Dental Surgery List September 2026"), Windows-1252 in places; the "Dentist Contractor List" of the same dataset names dentists and is not read |
| England and Wales opticians (`ods-opt`)  | `…getReport?report=eoptsite`                                                                                                                                                       | same layout, no status and no phone: open sites have no close date; domiciliary and mobile services, Scottish and Northern Irish head offices left out (#325)                 |
| Wales care homes (`ods-care`)            | `…getReport?report=ecarehomesite`                                                                                                                                                  | same layout, the country in column 27: the `WALES` rows only (from Care Inspectorate Wales, monthly); England's come from the CQC                                             |
| England care services (`cqc`)            | the `…_CQC_directory.csv` link of `https://www.cqc.org.uk/about-us/transparency/using-cqc-data`                                                                                    | CSV after 4 preamble lines, weekly ("This data was produced on 25 November 2026"); one kind per location from its service types (`CQC_KINDS`)                                 |
| Scotland care homes (`ci-care`)          | the latest "Datastore as at …" page linked from `https://www.careinspectorate.scot/resources-data/data-and-statistics/datastore`, and its `…datastoreexternal.csv`                 | CSV with a header, monthly; active care homes for adults on the public list                                                                                                   |
| Scotland hospitals (`phs-hosp`)          | latest CSV of `https://www.opendata.nhs.scot/api/3/action/package_show?id=hospital-codes` named "Current NHS Hospitals in Scotland"                                                | CSV with a header, updated when a hospital opens or closes; `CouncilArea` is the council area (ONS `S12` code)                                                                |
| Northern Ireland care homes (`rqia`)     | latest XLSX of `https://admin.opendatani.gov.uk/api/3/action/package_show?id=rqia-regulated-services`                                                                              | workbook, monthly; nursing (NH) and residential (RC) homes, the service number in brackets after the name                                                                     |
| Northern Ireland opticians (`bso-opt`)   | latest CSV of `…package_show?id=ophthalmic-surgery-list`                                                                                                                           | CSV with a header, quarterly ("Ophthalmic Surgery List September 2026"); a one-line address, the district (`LGD`)                                                             |
| Northern Ireland pharmacy (`bso-pharm`)  | latest CSV of `…package_show?id=dispensing-by-contractor` named "Dispensed Items by GP and Pharmacy, …"                                                                            | CSV with a header, monthly: one line per GP practice and pharmacy; only the pharmacy's columns are read (`Chemist`, `Contractor …`)                                           |
| Postcodes                                | `https://api.os.uk/downloads/v1/products/CodePointOpen/downloads?area=GB&format=CSV&redirect`                                                                                      | Code-Point Open ZIP (14 MB), one headerless CSV per postcode area, British National Grid, quarterly                                                                           |
| Towns                                    | `https://api.os.uk/downloads/v1/products/OpenNames/downloads?area=GB&format=CSV&redirect`                                                                                          | OS Open Names ZIP (100 MB), places import only: the cities, towns and villages (`populatedPlace`), quarterly                                                                  |
| Local authorities                        | ONS feature services `WD26_LAD26_CTYUA26_RGN26_CTRY26_UK_LU` (lookup) and `LAD_DEC_2026_UK_BFC` (boundaries, GeoJSON)                                                              | places import only; yearly vintages (`LAD26CD`, next year `LAD27CD`: the reader takes any vintage)                                                                            |
| Northern Ireland towns                   | `https://admin.opendatani.gov.uk/dataset/d27903f1-15e6-4c07-8564-ddc655e9c549/resource/411c6ea5-c079-43aa-bd62-438423d070cc/download/osni_open_data_-_gazetteer_-_place_names.csv` | OSNI gazetteer, 336 towns and villages, Irish Grid, published 2015; places import only                                                                                        |

A CKAN dataset publishes a new file per period, and its portal uploads several
periods the same day: the import takes the CSV (the RQIA's: XLSX) resource whose
**name** gives the latest month (`periodOfName`), then the most recently created.
The CQC's and the Care Inspectorate's files are reached by the links of their
pages (`GB_PAGE_LINKS`), whose file names change with each release. The URLs can be
overridden with `ETL_GB_{SOURCE}_URL` (`ETL_GB_ODS_GP_URL`, `ETL_GB_PHS_DENT_URL`…),
`ETL_GB_POSTCODES_URL`, `ETL_GB_LAD_LOOKUP_URL`, `ETL_GB_LAD_BOUNDARIES_URL`,
`ETL_GB_TOWNS_URL` and `ETL_GB_NI_TOWNS_URL` (next year's ONS vintage:
`…WD27_LAD27…`, `…LAD_DEC_2027…`).

Since its file of 2 December 2026, the CQC writes its phone numbers as numbers,
without the leading zero (`1244350500` for 01244 350500). The reader (`cqcPhone`)
puts the zero back on nine or ten digits that start with 1 to 9. Without it, a
run drops every CQC phone and the phone each NHS England dental page took from
the CQC. That is 42% of the UK's pages, which blocked `358-gb-reimport` (#364).

Not imported, and why: Public Health Scotland's "General Practitioner Contact
Details" (individual GPs with their GMC number) and the BSO's "Dentist
Contractor List" name people; the CQC's "care directory with filters" names
registered managers; the NHS Service Search API needs onboarding and a
connection agreement; Northern Irish postcode coordinates are licensed by Land &
Property Services; Scotland's opticians exist only as an FOI PDF without a
licence (NSS), and Wales's care homes are read from ODS rather than requested
from Care Inspectorate Wales by e-mail. All in
[`docs/data-requests/gb.md`](./data-requests/gb.md). The BSO's dispensing file
lists the pharmacies that dispensed NHS prescriptions in its month: one that
dispensed none that month is missing from it (rare), and is removed after two
runs without it.

### Identifiers

Each list is its own identifier scheme (a list that fails keeps its rows), and
the page URL ends with its key (`/gb/practice/{name}-{key}`):

| Scheme         | URL key   | Key                                                                                          |
| -------------- | --------- | -------------------------------------------------------------------------------------------- |
| `GB-ODS-GP`    | `a81001`  | ODS code of the GP practice, a letter and 5 digits (never `V`)                               |
| `GB-ODS-DENT`  | `v00003`  | ODS code of the dental practice, `V` and 5 or 6 digits                                       |
| `GB-ODS-PHARM` | `fm474`   | ODS code of the pharmacy, `F` and 4 characters                                               |
| `GB-PHS-GP`    | `sg10002` | Public Health Scotland's practice code                                                       |
| `GB-PHS-DENT`  | `sd2`     | Public Health Scotland's dental practice code                                                |
| `GB-PHS-PHARM` | `sp1030`  | Public Health Scotland's dispenser code                                                      |
| `GB-BSO-GP`    | `ng1`     | the BSO's practice number                                                                    |
| `GB-BSO-DENT`  | `nd…`     | derived: 10 hex digits of the SHA-256 of the normalized address and postcode (`niDentalKey`) |
| `GB-ODS-OPT`   | `opa0c1w` | ODS code of the optical site (5 letters and digits)                                          |
| `GB-ODS-CARE`  | `ocvlgy1` | ODS code of the Welsh care home site                                                         |
| `GB-CQC`       | `cq1080…` | the CQC location ID without its `1-`, or the ODS code an NHS trust site is registered under  |
| `GB-CI`        | `cics20…` | the Care Inspectorate's service number (`CS` and 10 digits)                                  |
| `GB-PHS-HOSP`  | `sha101h` | Public Health Scotland's hospital code                                                       |
| `GB-RQIA`      | `nr1299`  | the RQIA's service number (in brackets after the name)                                       |
| `GB-BSO-OPT`   | `no…`     | derived from the address, as a dental surgery's                                              |
| `GB-BSO-PHARM` | `np3182`  | the BSO's contractor (chemist) number                                                        |

A branch surgery is a site of its GP practice (one activity per site), not a
practice of its own; a branch whose parent is not an imported practice is left
out (`stats.batch.orphanBranches`). A Northern Irish dental surgery that moves
gets a new key, so a new page; the old one is removed after two runs.

### Minimisation and what is left out

- **Practices named after a person** (`DR A EXAMPLE & PARTNERS`, `MR B SAMPLE`,
  `Drs Demo, Test & Mock`: a personal title, a partners formula, initials and a
  surname alone, or a list of names without any organisation word,
  `namesAPerson` in `sources/gb/names.ts`) are shown under the first address
  line that names premises (`Falls Road Surgery`), else their street, else their
  town. The published name is **never stored**, not even as the "source" name;
  `stats.sources.{list}.minimised` counts them. Nearly every Northern Irish GP
  practice is published under its partners' names: its own name is its first
  address line.
- **A name that is only an address** (`27 WEST ROAD`, `UNIT 2`, published so or
  taken from the address lines, `isAddressName`) is given the practice's kind
  first (`Dental practice, 27 West Road`, `GP practice, Unit 2, Example Shopping
  Centre`), so that it reads as a practice and does not sort before every named
  one; a name that brackets its kind after the address is turned round
  (`543 - 547 ANLABY ROAD [THE DENTAL PRACTICE]` → `The Dental Practice, 543-547
  Anlaby Road`). A name with a word of a practice (`121 Pharmacy`, `130 Dental`)
  is a name (#286).
- **Scottish pharmacies** are published under their contractor company's name
  (`BOOTS UK LTD` 170 times, `DispLocationName`): each is named after its
  trading name (`contractorBrand`: a chain's brand, `Boots`, `Well`, `Rowlands
  Pharmacy`; else the company's name without its legal form when it is a
  pharmacy's, `Kemnay Pharmacy`; else `Pharmacy`, so that a holding company or a
  person is never named) and the place that tells it apart: its town, else its
  locality, its street, its address line (`Boots, Bearsden`, `Pharmacy, Annan`;
  `contractorPharmacyNames`, #286).
- **Dispensing GP practices** are listed by Public Health Scotland among the
  dispensers under their GP practice code (five digits; a pharmacy's has four):
  they are left out of the pharmacies (`skipped`, `dispensingPractices`) and
  their GP practice's page says it dispenses (`practitioner_qualifications`,
  `source = 'gb-dispensing'`), only when the run read both lists (#286).
- **Care services and opticians** (#325, `serviceDisplayName`): a company's
  legal form and the company before a trading name are left out (`PRIDE IN CARE
  LTD GLANDOVERY HOUSE` → `Glandovery House`, `… T/A VILLAGE PHARMACY`,
  `Trading As`), the parts of a name between dashes kept as its parts
  (`Mydentist, Church Street, Eccles`), and a part that names a person dropped
  (`Mrs A Example - 5 Sample Road` → `Care home, 5 Sample Road`). An optician's
  name is read strictly (`namesAPersonStrictly`): a forename and a surname
  (`ROBERT EXAMPLE`, `Example, Kenneth`) name a person; a place read so is only
  shown as the optician's address. Northern Irish pharmacies are named as
  Scotland's (`Alliance Pharmacy, Bangor`, `Pharmacy, Comber`), from the trading
  name after `T/A`; dispensing doctors (`DR …`) are left out.
- **Regulators' people**: the CQC's `Provider name`, the Care Inspectorate's
  `Manager_Name`, `ServiceProvider` and e-mail, the RQIA's `Current Manager` and
  `Provider` are never read; a mobile number (`+447…`), which a sole trader's can
  be, is not kept from the CQC's, the Care Inspectorate's and the RQIA's lists.
- **CQC dentists**: a dental practice of the CQC's directory at the postcode of a
  practice of NHS England's dental list is not given a page of its own; when the
  postcode has one practice in each list, the NHS page (which has no phone) takes
  the CQC's (`cqcDentalPractices`, `stats.batch.cqcDentists`). Without NHS
  England's list in the run, no CQC dentist is listed.
- Quarantined lines keep their **code only** (never a name).
- Left out (`stats.sources.{list}.skipped`): inactive and closed practices,
  prescribing cost centres that are not GP practices, appliance contractors,
  services inside prisons and immigration removal centres (`HMP`, `HMYOI`…), and
  the practices of the Isle of Man, Guernsey and Jersey (`IM`, `GY`, `JE`
  postcodes: the ODS lists include them, the UK does not); domiciliary and
  mobile opticians; children's care homes and the Care Inspectorate's services
  off its public list; home care agencies, supported living, GP services,
  ambulances and clinics of the CQC's directory; the RQIA's agencies, day care
  settings, independent hospitals and clinics; a care home registered twice
  (nursing and residential) is one page.
- GDPR objections: the lines of a suppressed key are dropped while parsing, and
  the purge of #116/#118 runs in the merge, as in France and Austria.

Names and addresses are printed in British English case (`titleCaseGb`:
`Stockton-on-Tees`, `St John's`, `McCann`, `NHS`), the legacy abbreviations
spelled out (`MEDICAL CTR` → `Medical Centre`); phone numbers are stored in
E.164 and printed the UK way (`formatPhoneGb`: `020 7946 0000`, `01642 672351`).

### Places and precision

Places (`directory.places`, `country = 'GB'`), imported once:

- **regions**: England's nine regions and the three other nations
  (`GB_REGIONS`, ONS codes); the UK's listings exist per region too (migration
  `0026_gb_market`): `/gb/gp-practices/north-east`, `/gb/gp-practices/wales`;
- **departments**: the 361 local authority districts (`E06000004`), their region
  from the ONS lookup and their centre from the ONS boundaries;
- **communes**: the cities, towns and villages of OS Open Names, and the OSNI
  gazetteer's towns, each in the authority whose boundary holds it (else the
  nearest within 3 km: a harbour on a simplified coastline); of two homonyms in
  one authority, the larger is kept. No arrondissements.

A site is located by its postcode (Code-Point Open, British National Grid
transformed by PostGIS): `geo_source = 'postcode'`, `geo_precision = 'street'`
(a postcode is the mean of about 15 addresses: never shown as if at the door).
It is placed (`stageGb` in `src/merge-gb.ts`):

1. in a local authority: the list's own (Scottish council areas), else the
   postcode's, else the Northern Irish district the dental list names, else the
   district the dental list's surgeries of the same postcode district all name
   (`BT20` → Ards and North Down);
2. in the town or village of that authority its address's last line before the
   post town names, when it is not the post town and lies within 3 km of the
   postcode (`3 High Street, Cuckfield, Haywards Heath` is in Cuckfield, #358:
   `placed_by = 'locality'`; the page then prints that town after the street,
   as it prints any town it places a site in); else in the town of that
   authority named like the address's post town, else like one of its locality
   lines; without an authority (Northern Ireland, a postcode
   too new for Code-Point Open), the only town of the nation with that name; a
   village is tried before its post town (`Brookeborough, Enniskillen`);
   in Northern Ireland, whose GP list often gives no town (`Erne Health Centre,
   Erne Road, BT74 6NN`), else the town in which most other sites of the same
   postcode sector (`BT74 6`), else district (`BT74`), are placed by their
   address (`placed_by = 'postcode area'`, #286; most rather than all since a
   care home can name its post town where the sector's other sites name their
   village, #325): never the district while a town is known; a Northern Irish
   optician's one-line address (`263 Example Rd Belfast`) is split after its
   last street word (`splitOneLineAddress`);
3. else in the authority's town nearest to the postcode, within 3 km;
4. else in the authority itself (London's boroughs list their practices there).

Northern Irish postcodes cannot be located with open data: a practice there
takes its town's centre (`geo_source = 'centroid'`, `geo_precision = 'city'`, no
map pin). The town is not printed twice: an address line ending with the town
the site is listed in loses it.

### Guards

Per list, before the merge (`GB_LIMITS` in `src/guards.ts`), as Austria's:

- the file is between 1 KB and 100 MB and parses (27 columns for ODS, the
  expected header columns elsewhere); otherwise the list is **left out**;
- at most 1% of its lines quarantined, and at least a floor of rows, about 5%
  of the November 2026 files (ODS GP 300, branches 100, ODS dental and
  pharmacies 500, Scotland 40, 50 and 60, Northern Ireland 15 and 15; opticians
  300, Welsh care homes 50, the CQC 500, the Care Inspectorate 50, Scotland's
  hospitals 12, the RQIA 25, Northern Ireland's opticians 15 and pharmacies 25):
  otherwise left out (never approvable). The floor catches an empty or broken file on a
  first run; afterwards the 5% change below blocks a truncated one;
- at most 5% more or fewer practices and 15% more or fewer bytes than the last
  successful run that loaded the list: otherwise **blocked** (approvable).

After staging: less than 98% of the sites placed in a local authority
(`gb.places`) or less than 97% of the sites of Great Britain located by postcode
(`gb.postcodes`) blocks the run (approvable). After the merge, the circuit
breakers and the orphan check apply to the UK's own pages only. A list left out
keeps its rows, and the command exits with code **3**.

### Schedule and monitoring

The scheduler runs `etl:gb $ETL_GB_SCHEDULE_ARGS` every Monday at 06:30 UTC,
after Austria's import (`docker/crontab`; one advisory lock for every import).
Alert on exit codes 1, 2 and 3 and on the import age, per market (the market
query of [Austria's monitoring](#schedule-and-monitoring) covers `gb`) and per list:

```sql
-- Days since each UK list was last loaded (alert above 9), and its practices then.
SELECT list, max(r.finished_at) AS last_loaded,
	extract(day FROM now() - max(r.finished_at))::integer AS age_days,
	(array_agg((r.stats -> 'sources' -> list ->> 'people')::integer ORDER BY r.id DESC))[1] AS practices
FROM directory.etl_runs r
CROSS JOIN LATERAL jsonb_object_keys(r.stats -> 'sources') AS list
WHERE r.source = 'gb' AND r.status = 'succeeded'
	AND NOT coalesce(r.stats -> 'sourceErrors' ? list, false)
GROUP BY list;

-- The UK's last runs: status, lists left out, placement and totals.
SELECT id, status, finished_at, stats -> 'sourceErrors' AS left_out,
	stats -> 'staged' AS staged, stats -> 'totals' AS totals
FROM directory.etl_runs WHERE source = 'gb' ORDER BY id DESC LIMIT 5;
```

The Scottish and Northern Irish lists are quarterly: their file changes four
times a year, so watch `etl_runs.files.{list}.resource` (the resource name, with
its period) as well.

### Measured run (files of 25 November 2026)

Laptop, local PostGIS 17 under emulation, dry run on a fresh database with the real
files (the run quoted in the pull request):

|             |                                                                                                                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duration    | 167 s in all: places 144 s (OS Open Names, once), postcodes 13–37 s, merge and read models about 20 s; a weekly run takes about 35 s                                                  |
| Memory      | peak RSS 1.1 GB on the first run (the places), about 300 MB on a weekly run                                                                                                           |
| Practices   | 31,240: ODS GP 6,558, ODS dental 9,712, ODS pharmacies 11,109, PHS GP 879, PHS dental 986, PHS pharmacies 1,345, BSO GP 304, BSO dental 347                                           |
| Left out    | 93 secure settings (prisons, removal centres), 42 practices of the Crown Dependencies, 116 appliance contractors, 60 branch surgeries of a practice that is not an active GP practice |
| Minimised   | 891 practices named after a person, shown under their premises or street (ODS 161 GP, 214 dental, 77 pharmacies; PHS 78, 16, 47; BSO GP 298)                                          |
| Sites       | 33,733 (2,493 branch surgeries), 33,027 located by postcode, 685 at their town's centre (Northern Ireland), 33,712 placed (99.9%), 28,680 in a town                                   |
| Indexable   | 31,219 practices (7,727 GP practices, 11,039 dental practices, 12,453 pharmacies); 3,380 indexable listing pages of 7,152                                                             |
| Places      | 12 regions, 361 local authorities, 16,854 towns                                                                                                                                       |
| Quarantined | 1 line (a Scottish dispenser without a valid postcode)                                                                                                                                |

### Measured run of the care services and opticians (files of 2 December 2026)

Dry run over an import of the same day's nine lists by the previous code (31,153
practices), the seventeen lists downloaded live (#325):

|              |                                                                                                                                                                                                                                                                       |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New lists    | ODS opticians 6,468 (of 9,517 lines), Welsh care homes 1,049, CQC 28,891 rows (14,910 care homes, 1,361 hospitals, 270 hospices, 219 urgent care centres, 12,131 dentists), Care Inspectorate 982, PHS hospitals 244, RQIA 439, BSO opticians 261, BSO pharmacies 507 |
| CQC dentists | 2,380 given a page (private practices); 9,751 at the postcode of an NHS England practice, of which 4,958 gave that page its phone                                                                                                                                     |
| Minimised    | ODS opticians 922, CQC 336, BSO opticians 27, BSO pharmacies 18, Welsh care homes 6, Care Inspectorate 2, PHS hospitals 1                                                                                                                                             |
| Left out     | 98 domiciliary opticians, 93 Scottish and Northern Irish optical head offices, 118 CQC secure settings, 395 children's homes, 31 Northern Irish homes registered twice, 6 dispensing doctors                                                                          |
| Quarantined  | 1 Northern Irish pharmacy (a postcode without its last part)                                                                                                                                                                                                          |

The page counts and the breaker's measure are in the release task
`0325-325-gb-reimport.ts`.

### Local development

```sh
bun run etl:gb --source-dir packages/etl/fixtures/gb --offline   # synthetic data
bun run --cwd packages/etl fixtures:gb                           # regenerate the fixtures
```

`packages/etl/fixtures/gb` holds **synthetic** files in the exact formats of the
seventeen lists (the RQIA's a workbook), of Code-Point Open (one CSV of the archive), OS Open Names (one CSV),
the OSNI gazetteer and the ONS lookup and boundaries (real authority codes and
town names with approximate points and square boundaries), generated by
`packages/etl/fixtures/generate-gb.ts`: made-up practices and "persons", streets
that do not exist, postcodes ending in `Z` letters, codes in ranges the real
lists do not use, phone numbers in Ofcom's drama ranges, and fillers above the
row floors. Never commit real rows. `test/gb-integration.test.ts` imports them
next to the French and Austrian fixtures: the other markets untouched both ways,
no person's name stored, placement (postcode, town, nearest town, local
authority, Northern Ireland by town), region listings, idempotence, a dry run, a
list left out (and branch surgeries kept when only their report fails),
absences, objections, the breaker and `--approve`.

## Czechia

`etl:cz` builds Czechia's directory (`/cz`) from the National Register of
Healthcare Providers (issue #131, [ADR 0002](./adr/0002-multi-country.md#czechia-cz)).
Everything above about roles, ownership, the outbox and `--approve` applies; this
section says what differs.

```sh
bun run etl:places --country cz   # once (etl:cz does it on its first run), then yearly
bun run etl:cz                    # weekly (the register publishes monthly: an unchanged export is skipped)
bun run etl:cz --dry-run          # everything, then roll back
bun run etl:cz --approve=<run_id> # accept what a blocked run reported
```

A Czech page is a **facility** (zdravotnické zařízení) at its place of care, the
register's own unit: a general practitioner's or a specialist's practice, a
dental practice, a pharmacy, a home care agency. A facility of a sole trader is
published under the person's name (`MUDr. Jana Ukázková`): the page keeps the
name as the register publishes it (the Czech DPA allowed basic profiles in 2013;
see the ADR), and an objection removes it.

### Sources

Verified on 26 November 2026 on each publisher's page. Both are under
**CC BY 4.0**; their attribution is printed on the data sources page (`/cz/data`)
and kept in `czechia.registries` (`packages/core/src/country/cz.ts`).

| Source                                                                    | Distribution                                                                                                                                                              | Format, update                                                                                                                                            |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NRPZS: Místa poskytování zdravotních služeb (ÚZIS ČR, Ministry of Health) | `https://datanzis.uzis.gov.cz/data/NR-01-NRPZS/NR-01-06/Otevrena-data-NR-01-06-nrpzs-mista-poskytovani-zdravotnich-sluzeb.csv` (catalogue page: nzip.cz, dataset 1823)    | CSV with a header, 49 quoted columns, UTF-8, about 27 MB and 41,000 lines; "Aktualizace měsíční" (monthly, the file of November 2026 is dated 1 November) |
| RÚIAN, state file of the basic data set (ČÚZK)                            | `https://vdp.cuzk.gov.cz/vymenny_format/soucasna/{YYYYMMDD}_ST_UZSZ.xml.zip`, the last day of the previous month (then the month before, while the 1st's file is not out) | VFR 3.1 XML (GML 3.2) in a ZIP, 4.7 MB (51 MB inflated), monthly; definition points in EPSG:5514; places import only                                      |

`ETL_CZ_URL` and `ETL_CZ_PLACES_URL` override them. The NRPZS also has a search
application (nrpzs.uzis.cz); the bulk export is enough and is the one read.

### Identifiers

One scheme, `CZ-NRPZS`: the facility number `ZZ_ID` ("Jednoznačný identifikátor
zdravotnického zařízení"), and the page URL ends with it
(`/cz/zarizeni/mudr-jana-ukazkova-900001`). The site is the place of care
(`ZZ_misto_poskytovani_ID`), the activity `{ZZ_ID}@{place}`. The facility code
`ZZ_kod` is not used: it begins with the provider's company number (IČO).

### Minimisation and what is left out

- Read from a line: the facility number, name, kind and fields of care, the place
  of care (number, municipality, district, region, postcode, street and number,
  point) and the provider's phone number and legal type. **Never read into a
  row, so never stored**: the provider's IČO (and `ZZ_kod`), seat (a sole
  trader's home address), professional representative, e-mail, fax, data box,
  web address, date of activity, founder and legal form. The file holds no
  birth number.
- The provider's phone number is stored as the place's only when at most three
  lines of the file carry it (`MAX_PHONE_ROWS`): a chain prints its head office's
  number on every pharmacy (`stats.sources.nrpzs.counters.sharedPhones`).
- `stats.sources.nrpzs.counters.naturalPersons` counts the facilities of sole
  traders; quarantined lines keep their facility number only (never a name).
- Kinds imported (`CZ_FACILITY_KINDS` in `packages/core/src/taxonomy/cz.ts`):
  320 general practitioners, 321 paediatricians, 322 dentists, 323
  gynaecologists, 324 specialists (listed under their primary field of care,
  `primaryCzSpecialty`), 340 clinical psychologists, 341 speech therapists, 350
  home care, 351 physiotherapists, 353 midwives, 510 pharmacies. Every other kind
  is left out and counted by kind in `stats.sources.nrpzs.skipped`: hospitals and
  their wards, spas, laboratories and dental laboratories, opticians, ambulance
  and transport services, blood and plasma centres, social care homes, the
  outpatient centres of several fields (`301`, `302`), other non-physician
  facilities (`359`: mostly dental hygienists) and the rest. The register itself
  leaves out the facilities of the Ministries of the Interior and of Justice
  (prisons).
- Every field of care of a facility is stored as a qualification (`source =
'obor'`, the label as published).
- GDPR objections: the lines of a suppressed facility number are dropped while
  parsing (`stats.suppressedLines.nrpzs`), and the purge of #116/#118 runs in the
  merge, as in the other markets.

### Places and precision

Places (`directory.places`, `country = 'CZ'`), from RÚIAN, imported once:

- **regions**: the 14 kraje, coded by NUTS 3 (`CZ010`); no listing pages, they
  group the districts on the directory page (as France's regions);
- **departments**: the 76 okresy, coded by LAU 1 (`CZ0642`), and Prague, which has
  no district in RÚIAN, as `CZ0100` "Praha" (the code the register uses);
- **communes**: the 6,258 obce (RÚIAN code), centre = the definition point
  transformed to WGS 84 by PostGIS; a slug unique within the district (`pohled`,
  `pohled-573591`);
- **arrondissements**: Prague's 22 správní obvody (`Praha 1`…`Praha 22`, slug
  `praha-1`), whose city page, like Paris's, is the department's (migration
  `0027_cz_market` skips the municipality of Prague, 554782, as the parent of its
  districts).

A site takes the register's point (`ZZ_GPS`, `POINT(lat lng)`, latitude first;
`geo_source = 'source'`, `geo_precision = 'address'`). It is placed (`stageCz` in
`src/merge-cz.ts`):

1. in Prague, in the district the register names (`Praha 8`);
2. elsewhere, in the only municipality of the district with the register's
   municipality name, else the nearer of two that share it;
3. else in the nearest Prague district, or the nearest municipality of the
   district within 20 km;
4. else in the district itself.

A line without a point (0.2%) takes its municipality's centre (`geo_source =
'centroid'`, `geo_precision = 'city'`, no map pin).

### Guards

Before the merge (`CZ_LIMITS` in `src/guards.ts`):

- the file is between 10 KB and 300 MB and has the register's 49 columns;
  otherwise the run **fails** (one list: nothing is left out, the pages stay);
- at most 1% of its lines quarantined, at least 1,000 data lines and 300
  facilities imported (never approvable);
- at most 5% more or fewer facilities and 15% more or fewer bytes than the last
  successful run: otherwise **blocked** (approvable).

After staging: less than 98% of the sites placed in a municipality or a Prague
district (`cz.places`) or less than 97% located at the register's point
(`cz.points`) blocks the run (approvable). After the merge, the circuit breakers
and the orphan check apply to Czechia's own pages only.

### Schedule and monitoring

The scheduler runs `etl:cz $ETL_CZ_SCHEDULE_ARGS` every Monday at 07:30 UTC,
after the UK's import (`docker/crontab`; one advisory lock for every import).
Alert on exit codes 1 and 2 and on the import age (the market query of
[Austria's monitoring](#schedule-and-monitoring) covers `cz`): the export is
monthly, so a run is `skipped` most weeks and the age of the last `succeeded`
run can reach five weeks; alert above 40 days.

```sql
-- Czechia's last runs: status, file date, placement, minimisation and totals.
SELECT id, status, finished_at, files -> 'nrpzs' ->> 'lastModified' AS published,
	stats -> 'staged' AS staged, stats -> 'sources' -> 'nrpzs' -> 'counters' AS counters,
	stats -> 'totals' AS totals
FROM directory.etl_runs WHERE source = 'cz' ORDER BY id DESC LIMIT 5;

-- Days since the export last changed and was imported (alert above 40).
SELECT max(finished_at) AS last_import, extract(day FROM now() - max(finished_at))::integer AS age_days
FROM directory.etl_runs WHERE source = 'cz' AND status = 'succeeded';
```

### Measured run (files of 1 November 2026)

Laptop, local PostGIS 17 under emulation, fresh database, real downloads (the run
quoted in the pull request):

|              |                                                                                                                                                                                                                     |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duration     | places 6 s (download included), peak RSS 0.3 GB; dry run 44 s (download 27 s), peak RSS 1.2 GB; a forced rerun of the same file 20 s, 1.0 GB; an unchanged week 0.1 s                                               |
| Lines        | 41,136: 33,173 facilities imported, 7,963 of kinds left out, 0 quarantined                                                                                                                                          |
| Facilities   | GP 5,324 · paediatricians 1,973 · dentists 5,616 · gynaecologists 1,627 · specialists 10,785 · pharmacies 2,527 · home care 949 · physiotherapists 2,767 · psychologists 702 · speech therapists 611 · midwives 292 |
| Sole traders | 13,373 facilities of a natural person                                                                                                                                                                               |
| Phones       | 15,221 sites with a number; 2,944 head-office numbers left out (shared by more than three lines)                                                                                                                    |
| Sites        | 33,173: 33,101 at the register's point (99.8%), 72 at their municipality's centre; 27,598 in a municipality, 5,571 in a Prague district, 4 in their district only                                                   |
| Indexable    | 33,173 facility pages; 4,318 indexable listing pages of 13,330                                                                                                                                                      |
| Places       | 14 regions, 77 districts (76 and Prague), 6,258 municipalities, 22 Prague districts                                                                                                                                 |

### Local development

```sh
bun run etl:cz --source-dir packages/etl/fixtures/cz --offline   # synthetic data
bun run --cwd packages/etl fixtures:cz                           # regenerate the fixtures
```

`packages/etl/fixtures/cz` holds a **synthetic** export in the register's exact
format (`nrpzs.csv`) and a small RÚIAN state file (`ruian-st-uzsz.xml`: the 14
regions, five districts, twelve municipalities and Prague's 22 districts, with
their real codes and definition points), generated by
`packages/etl/fixtures/generate-cz.ts`: made-up facilities and sole traders
(facility numbers from 900001, company numbers from 99), made-up streets, seats,
representatives and e-mails (to check they are never stored), a chain sharing a
head-office number, and lines of kinds left out above the line floor. Never commit
real rows. The anchors the end-to-end tests use: `900001` MUDr. Jana Ukázková
(GP, Praha 2), `900002` a pharmacy in Brno, `900003` a cardiologist's practice in
Ostrava, `900004` a dental practice without a street (Chocerady 15), `900005` a
physiotherapist objected to in the integration test. `test/cz-integration.test.ts`
imports them next to the French, Austrian and UK fixtures: the other markets
untouched both ways, nothing of the provider stored, placement (Prague districts,
municipality, nearest, centre), read models with Prague's city page skipped,
idempotence, a dry run, an unreadable export, absences, objections, the breaker
and `--approve`.

## Spain

`etl:es` builds Spain's directory (`/es`) from the General Register of health
centres, services and establishments (REGCESS, Ministerio de Sanidad; issue #148,
[ADR 0002](./adr/0002-multi-country.md#spain-es)). Everything above about roles,
ownership, the outbox and `--approve` applies; this section says what differs.

```sh
bun run etl:places --country es   # once (etl:es does it on its first run), then yearly
bun run etl:es                    # weekly (the register publishes monthly: unchanged extracts are skipped)
bun run etl:es --dry-run          # everything, then roll back
bun run etl:es --approve=<run_id> # accept what a blocked run reported
bun run etl:es --geocode-limit 2000 # ask CartoCiudad for at most 2,000 new addresses this run
bun run etl:es --point-lists none   # no regional list of points
```

A Spanish page is a **centre** (centro or establecimiento sanitario), the
register's own unit: a hospital, a health centre or local surgery of the public
network, a doctor's practice, another health professional's practice, a
polyclinic, a dental clinic, a pharmacy. Many practices and most pharmacies are
registered under the professional's name (`DRA. ANA EJEMPLAR FICTICIA`, a
titular pharmacist): the page keeps the name as the register publishes it,
cased, as the data of a sole trader or liberal professional in that capacity
(LOPDGDD, art. 19.3), with the article 14 information on the privacy page, and an
objection removes it.

Catalonia's **care homes for older people** (#374), which REGCESS does not hold (it
registers health centres, not social care), are pages too: the assisted residences
and residential homes of the Generalitat's register of social entities, services and
establishments (RESES), keyed by their RESES number, listed under `residencias` and
located by the Generalitat's directory of facilities. Elsewhere in Spain no care home
is listed yet.

### Sources

Verified on 26 November 2026 on each publisher's page.

| Source                                                                                                          | Distribution                                                                                                                                                  | Format, update                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REGCESS, monthly extracts (Ministerio de Sanidad)                                                               | `https://regcesslm.sanidad.gob.es/recesAdminWeb/lm/GetExcelListadoMensual?tipoListado={C1,C2,E}` (linked from the register's download page, regcess.mscbs.es) | XLSX, one worksheet, shared strings: `centros_C1.xlsx` 0.2 MB (929 hospitals), `centros_C2.xlsx` 18 MB (119,577 centres), `centros_E.xlsx` 5.6 MB (40,541 establishments); monthly, no date header |
| IGN, OGC API Features: `administrativeunit` (Líneas Límite Municipales) and `nuc` (IGR Poblaciones, INE nuclei) | `https://api-features.ign.es/collections/{administrativeunit,nuc}/items?f=json&limit=10000&skipGeometry=true`, following the `next` links                     | GeoJSON without geometry: 8,294 units (4 MB) and 37,497 population centres (26 MB, 4 pages); places import only                                                                                    |
| Generalitat de Catalunya, "Registre d'entitats, serveis i establiments socials" (RESES, `es-cat-reses`, #374)   | `https://analisi.transparenciacatalunya.cat/api/views/ivft-vegh/rows.csv?accessType=DOWNLOAD`                                                                 | CSV, 1.9 MB, 6,883 services (3 December 2026); weekly. 974 assisted residences and 77 residential homes for older people read; `Registre` (`S04784`) is the page's key                             |

The points of the centres (#329), verified on 2 December 2026 on each publisher's
page:

| Source (`geo_source`)                                                                            | Distribution                                                                                                                                                                           | Format, update, join                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Comunidad de Madrid, "Centros, servicios y establecimientos sanitarios" (`es-madrid-centros`)    | `https://datos.comunidad.madrid/dataset/d8a0a444-adf5-4c04-8999-0eac3de52cb7/resource/2948b4da-8b39-42b7-b667-779a5284f39d/download/centros_servicios_establecimientos_sanitarios.csv` | CSV `;` with a BOM, 7.9 MB, one row per centre and care unit (45,994 rows with a point); daily. `centro_nro_registro` is REGCESS's `Código Autonómico` of the community's C1 and C2 centres; ETRS89 / UTM 30N             |
| Comunidad de Madrid, "Oficinas de farmacia" (`es-madrid-farmacias`)                              | `https://datos.comunidad.madrid/dataset/2d682b1d-e2e8-4c6f-b902-7a3f108e2fb9/resource/904a161b-f339-4296-be61-1ae914494c89/download/oficinas_farmacia.csv`                             | CSV `;`, 0.3 MB, 2,959 pharmacies; weekly. `CODIGO_NACIONAL_CCN` is REGCESS's own code; UTM 30N with decimal commas                                                                                                       |
| Junta de Castilla y León, "Registro de centros sanitarios de Castilla y León" (`es-cyl-centros`) | `https://analisis.datosabiertos.jcyl.es/api/explore/v2.1/catalog/datasets/registro-de-centros-sanitarios-de-castilla-y-leon/exports/csv?delimiter=%3B`                                 | CSV `;`, 3 MB, 10,488 centres; monthly (dated by the catalogue's `data_processed`: the export has no `Last-Modified`). `no_de_registro` (`37-C22-0582`) is the `Código Autonómico` with punctuation; `posicion` in WGS 84 |
| Gobierno de Navarra, SITNA "Farmacias" (`es-navarra-farmacias`)                                  | `https://idena.navarra.es/descargas/DOTACI_Sym_Farmacias.zip`                                                                                                                          | Zipped point shapefile (Windows-1252), 602 pharmacies; when it changes. `IDFARMACIA` (`F00242`) is the `Código Autonómico`; UTM 30N                                                                                       |
| Generalitat de Catalunya, "Establiments sanitaris autoritzats" (`es-cat-farmacies`)              | `https://analisi.transparenciacatalunya.cat/api/views/nrmq-ytje/rows.csv?accessType=DOWNLOAD`                                                                                          | CSV, 1.8 MB; weekly. Pharmacies only (`Codi tipus establiment = F`, 3,289 with a point); `Número registre` is the `Código Autonómico`, `Codi municipi` the INE code; WGS 84                                               |
| Generalitat de Catalunya, "Clíniques dentals autoritzades" (`es-cat-dentals`)                    | `https://analisi.transparenciacatalunya.cat/api/views/67jd-4x4g/rows.csv?accessType=DOWNLOAD`                                                                                          | CSV, 1 MB, 3,630 clinics with a point; weekly. `Codi del centre` is the `Código Autonómico` of the C251 clinics                                                                                                           |
| Generalitat de Catalunya, "Equipaments de Catalunya" (`es-cat-equipaments`, #374)                | `https://analisi.transparenciacatalunya.cat/api/views/8gmd-gz7i/rows.csv?accessType=DOWNLOAD`                                                                                          | CSV, 16 MB, 34,545 facilities; weekly. Only its 1,050 care homes for older people are read, joined on the INE municipality (`Codi del municipi`, six digits, its leading zero dropped) and the name RESES gives           |
| CartoCiudad's geocoder, IGN/CNIG (`es-cartociudad`)                                              | `https://www.cartociudad.es/geocoder/api/geocoder/candidates` and `/reverseGeocode`                                                                                                    | JSON, one address (or point) a request; asked for the addresses no list locates                                                                                                                                           |

Only a list's code, point and municipality are read, and in Catalonia's lists the
establishment's phone (#374): never a holder's name (`TITULARES_NOMBRE`,
`titularidad`, `TITULAR`, `Titular`), a tax number (`NIF`), an e-mail or a capacity.
A Catalan list's phone completes a centre it places whose register gives none (never
replaces one); a number more than three rows of the list share is a chain's and is not
read (`stats.points.lists.<list>.phones` counts the phones given). `ETL_ES_POINT_LISTS`
(`--point-lists`) chooses the lists, `ETL_ES_POINTS_<LIST>_URL` overrides one,
`ETL_ES_CAT_RESES_URL` the register of social services, `ETL_ES_CARTOCIUDAD_URL` the
geocoder.

Considered and left out, with the reason:

- **Euskadi** ("Farmacias y botiquines", "Centros de salud públicos", CC BY 4.0 on
  opendata.euskadi.eus, compatible): no code joins REGCESS (`idif` is not the
  regional code); the pharmacies join by phone and the centres by name only, which
  can put a point on the wrong centre. CartoCiudad locates them from the register's
  address instead.
- **Illes Balears** ("Farmàcies", CKAN `cc-by`, compatible): its rows were last
  edited in November 2020 and its file in April 2026, so a pharmacy that moved would
  get its old point; CartoCiudad locates the register's current address.
- **Comunitat Valenciana** (ICV centres layer, CKAN `cc-by`, compatible): 17 of
  249 `cen_cod` match REGCESS, the rest only by name.
- **CartoCiudad's health-service place names** (`SEIG_C_<code>`): they carry
  REGCESS codes, but only 40% of a sample of 200 current centres was found, some
  under older codes; their entrances are used when a candidate names the
  centre's own street and number in brackets.
- **Catalonia's health centres in "Equipaments de Catalunya"** (730 primary care
  centres and local surgeries, 70 hospitals, 99 continuous care, 162 mental health,
  122 social-health and 59 addiction centres, with points, phones and an "Horari"
  text, #374): they share no code with REGCESS, and only 135 of the 730 primary care
  centres have a REGCESS centre of the same name in their municipality (names and
  addresses are written otherwise: `CAP Larrard - Equip La Salut`, `Consultori local
  Menàrguens` at another address than the register's), so a point or a phone could
  land on the wrong centre; Spanish pages have no model for a source's opening hours
  either. CartoCiudad locates them from the register's address instead.
- **The other establishments of "Establiments sanitaris autoritzats"** (1,389
  opticians, 665 hearing-aid and 214 orthopaedic shops, 109 first-aid kits): REGCESS
  types left out for all of Spain (E2 to E5), not added for one community.
- **RESES's other services** (day centres, home help, homes for people at risk of
  exclusion, with HIV, a mental illness or in a crisis, sheltered housing): not care
  homes, and several are homes of vulnerable people whose addresses must never be
  published.

The register's server answers a descriptive client (`apercura-etl …`, the import's
user agent); the old host regcess.mscbs.es refuses a bare browser user agent.
`ETL_ES_C1_URL`, `ETL_ES_C2_URL`, `ETL_ES_E_URL` and `ETL_ES_PLACES_URL` (the
API's base) override them. The services within centres (`C3`) are not read.

**Licences.** The Ministry's legal notice (sanidad.gob.es/avisoLegal, Ley
37/2007 on the reuse of public sector information) authorises reuse, commercial
or not, on three conditions: cite the source, give the date of the last update,
and not distort the data. Pages and the data sources page print "Fuente:
Ministerio de Sanidad, REGCESS, actualizado {date}" (the date of the import that
read the extracts). The IGN's data are under CC BY 4.0 (Orden FOM/2807/2015,
Condiciones_licenciaUso_IGN.pdf), attributed as a derived work: "Obra derivada de
Líneas Límite Municipales e IGR Poblaciones 2025 CC-BY 4.0 ign.es". OpenStreetMap
is not used (ODbL share-alike). The points' sources:

- Madrid's two lists (CKAN `cc-by`, the CC BY 4.0 legal code), Castilla y León's
  ("CC BY 4.0 ES") and Navarra's (CKAN `CC-BY-4.0`): "Fuente: {publisher}, {list},
  CC BY 4.0, actualizado {date of its data}".
- Catalonia's four lists (establishments, dental clinics, RESES, "Equipaments de
  Catalunya") **state no licence of their own**: each dataset's metadata reads "See
  Terms of Use" (`license: SEE_TERMS_OF_USE`, checked on 4 December 2026 on
  analisi.transparenciacatalunya.cat) and links to the Generalitat's licences page
  (administraciodigital.gencat.cat/…/dades-obertes/informacio-practica/llicencies/).
  That page describes the "Llicència oberta d'ús d'informació – Catalunya" (reuse,
  distribution, public communication and derived works, citing "Generalitat de
  Catalunya. Departament de [nom departament]" with the date of the last update,
  without altering the data or its meaning; **"No s'autoritza el subllicenciament de
  les dades"**), but also warns that it is not the only licence in use and that each
  dataset's metadata names the one that applies, which these do not. Their licence is
  therefore recorded as **not stated, under review**: the registries, the data page
  and this file say so, never "open licence". The owner decided to take the data now
  and settle the licence later (#374). Meanwhile they are used as that page asks:
  credited with the department and the date of their data (RESES: "Generalitat de
  Catalunya. Departament de Drets Socials i Inclusió"; the directory: "… Departament de
  la Presidència. Direcció General de Serveis Digitals i Experiència Ciutadana"), shown
  on the pages only (public communication), downloaded by each deployment from the
  Generalitat itself (the repository holds code and synthetic fixtures, never a
  Catalan row), and never offered by an export, API or dump under another licence (no
  sub-licensing). The request to confirm the licence is in
  [`docs/data-requests/es.md`](./data-requests/es.md).
- CartoCiudad: "Se permite el uso libre y gratuito de los datos para cualquier
  propósito legítimo, incluido el comercial y la publicación … siempre que se
  mencionen la autoría y propiedad del siguiente modo: «CC BY 4.0
  www.scne.es/productos.html#CartoCiudad»" (cartociudad.es/web/portal/faq). No
  rate limit is published: the import asks four requests at a time, backs off on a
  429 or a server error, and caches every answer (below).

Every source is in `spain.registries` (`packages/core/src/country/es.ts`). The data
page credits each with its licence and the date of its data (a list's own date:
its file's `Last-Modified` or its catalogue's; REGCESS and CartoCiudad by the last
import); a centre's page credits REGCESS, the IGN and the source of its own point
(`sites.geo_source`).

### Identifiers

Two schemes. `ES-REGCESS`: the normalised centre code `CCN` (ten digits, the
community's INE code first, `1328900001`), and the page URL ends with it
(`/es/centro/clinica-dental-ejemplo-centro-1328900001`). `ES-CAT-RESES` (#374): a
Catalan care home's RESES number (`S` and five digits, `S99001`), which the URL ends
with in lower case (`/es/centro/residencia-exemple-s99001`); its site and activity are
keyed by the same number (`source = 'es-cat-reses'`). The two never meet: a CCN has
ten digits, a RESES number a letter. A centre has one site,
its address, keyed by the same code (`source` per extract: `es-regcess-c1`,
`es-regcess-c2`, `es-regcess-e`), and one activity `{CCN}@{CCN}`. The regional
code (`Código Autonómico`) is read only to find a centre's point in its
community's list (folded to capitals and digits: `37-C22-0582` is `37C220582`); it
is neither shown nor stored.

### Minimisation and what is left out

- Read from a row: the centre code, type, name, community, province and INE
  municipality codes, municipality name, type of way, street, number, postcode,
  phone, dependency group (public or private) and care units, and the regional
  code to join the lists of points. **Never read into a row, so never stored**:
  e-mail, fax, web address, health area, functional dependency, authorisation
  dates, structural changes and beds. No per-person register (REPS, the colegios'
  lists) is read.
- A phone is stored as the centre's only when at most three rows of its extract
  carry it (`MAX_PHONE_ROWS`): a chain or a regional switchboard prints one
  number on many centres (`stats.sources.<extract>.counters.sharedPhones`);
  `000000000` stands for no number.
- Names and streets are in capitals without most accents: `titleCaseEs`
  (`src/sources/es/names.ts`) cases them (`Centro de Salud de Albatera`, `Calle
Alcala, 10`, `S.L.`, `Dra.`); no accent is added, but for a name's municipality,
  written as the register writes the municipality (`Centro de Salud de Cangas de
  Onís`, `withTownSpelling`, #356). An article after the word naming a kind of
  centre begins its proper name and takes a capital (`Hospital Universitario La
  Paz`); elsewhere it stays small (`Farmacia de la Plaza`, `Isabel la
  Catolica`). A street without a number reads `s/n` (`S/N 0`, `SN`, `S/N BAJO` →
  `s/n, Bajo`); the register's `0` is no number.
- The Comunidad de Madrid registers its pharmacies under their regional number
  (about 1,780 rows whose `Nombre Centro` is `1000`, the same as their
  `Código Autonómico`), with no other name. Such a pharmacy is named after its
  address, `Farmacia Avenida de Oporto 15, Madrid` (`esNumberedPharmacyName`,
  the municipality's article put first: `Las Rozas de Madrid`). No owner's name
  is printed that the register does not give as the centre's name
  (`stats.sources.regcess-e.counters.pharmaciesNamedByAddress`).
- A renamed centre takes the slug of its new name. Its URL still ends with the
  same `CCN`, so the old address resolves and redirects (308) to the new one.
  The import's role may not write slugs: it asks
  `directory.follow_renamed_slugs` (migration 0053, see
  [Database roles](#database-roles)).
- Types imported (`ES_CENTRE_TYPES` in `packages/core/src/taxonomy/es.ts`): C11
  to C14 hospitals, C231 health centres and C232 local surgeries (one listing,
  `centros-de-salud`), C21 doctors' practices and C22 other health professionals'
  practices (listed under their primary care unit, `primaryEsSpecialty`), C24
  polyclinics, C251 dental clinics, E1 pharmacies. Every other type is left out
  and counted by type in `stats.sources.<extract>.skipped`: other inpatient
  centres, mobile units, diagnostic, dialysis, assisted reproduction, day surgery,
  abortion, transfusion, tissue bank, mental health, medical examination and other
  specialised centres, other outpatient providers; first-aid kits, opticians,
  orthopaedic and hearing-aid shops.
- A practice of another profession whose only unit is "U.900 Otras unidades
  asistenciales" and whose name says psychology is listed with the
  psychologists (general health psychologists, whom the register files there):
  `stats.sources.regcess-c2.counters.psychologistsByName`.
- Every care unit of a centre is stored as a qualification (`source =
'oferta'`, `U.7` "Cardiología"), and its dependency (`source = 'dependencia'`,
  `PUBLIC` "Público" or `PRIVATE` "Privado").
- RESES (#374): read from a row, the service number, name, typology, address,
  municipality, postcode, phone and whether a public body or a private one runs it
  (`Qualificació`, stored as the dependency). **Never read**: the holder's name
  (`Titular`), tax number (`NIF`), capacity, registration date, district and
  comarca. Only the typologies "Servei de residència assistida per a gent gran" (`RA`)
  and "Servei de llar residència per a gent gran" (`LR`) are imported
  (`ES_CARE_HOME`, listing `residencias`); every other service is counted in
  `stats.sources.es-cat-reses.skipped`. The address is printed with its type of way
  spelt out (`C.  Bonavista, 10-14` → `Carrer Bonavista, 10-14`); names are printed as
  the register writes them, accents included. A phone more than three services share
  is a group's, not stored.
- GDPR objections: the rows of a suppressed centre code are dropped while parsing
  (`stats.suppressedLines`), and the purge of #116/#118 runs in the merge, as in
  the other markets; a care home's objection is recorded under `ES-CAT-RESES`.

### Places and precision

Places (`directory.places`, `country = 'ES'`), from the IGN, imported once:

- **regions**: the 17 autonomous communities and Ceuta and Melilla (INE code
  `01`–`19`); no listing pages, they group the provinces on the directory page;
- **departments**: the 52 provinces (INE code `01`–`52`), slugged before the
  communities, so `cantabria` is the province and `cantabria-06` the community;
- **communes**: the 8,132 municipalities (INE code `28079`), a bilingual name's
  two forms slugged once when they read the same (`València/Valencia` →
  `valencia`), unique within the province; the shared territories (province `53`)
  are left out.

A municipality's point is its capital population centre's (the IGN's `nuc` with
the municipality flag), else its most populous centre's; 33 municipalities have
none (8,099 of 8,132 located, 8,056 by their capital).

RESES gives a municipality's name (`Masnou, el`), not its code: a care home is placed
in the municipality of the province of its postcode whose IGN name is the same
without article, accent or punctuation (`municipalityKey`: `El Masnou`); a name two
municipalities of a province share places neither, and a home whose municipality is
not found is quarantined (all 1,051 were found on 3 December 2026). A site is placed
(`stageEs` in `src/merge-es.ts`) in the municipality of the register's INE code,
else in its province, **always**: a point never moves a page to another
municipality.

### Points

The register publishes **no coordinates**. A site is located
(`src/sources/es/locate.ts`), best source first:

1. **A regional list's point**, joined on the code the register gives the centre
   (`Código Autonómico`, or the CCN for Madrid's pharmacies), at address precision
   (`geo_precision = 'address'`, `geo_source` the list's id: a map pin). A Catalan care
   home, which shares no code with the directory of facilities, is joined on its INE
   municipality and its name, which the directory copies from RESES (1,049 of 1,051
   on 3 December 2026); a name two rows of a municipality share joins neither.
2. Else **CartoCiudad's entrance of its address** (`src/sources/es/cartociudad.ts`,
   `geo_source = 'es-cartociudad'`): the register's address is asked for up to three
   times, stopping at the first exact answer: `<type> <name> <number>, <town>`,
   then without the type (the local language may write it otherwise: `Etorbidea`,
   `Rúa`), then `<name> <number>` within the postcode. Only an entrance (`portal`) of
   the register's own municipality (`muniCode`) on the same street is taken: its
   own number at address precision, else the nearest number on the same side of
   the street (ten numbers at most) at street precision. A health service's place
   name that gives its entrance in brackets counts as an entrance. An address
   without a number (`S/N`, a road's kilometre) is not asked for.
3. Else **its municipality's point**, at city precision (`geo_source =
   'centroid'`), as before: no map pin, and the page says its distance is the
   municipality's.

Search radius, distances, listings' order and maps all read `sites.location`, so
they use the better point at once; JSON-LD gives `geo` for address and street
precision only.

**Checks.** A regional point is set aside (and the centre goes on to CartoCiudad),
counted in `stats.points.lists.<list>.suspect` with up to twenty centre codes in
`stats.points.suspectSamples`, when:

- the list puts the centre in another municipality than the register (its INE
  code, or its name for Madrid's lists): `municipality`;
- more than twenty centres of the list share the point (a town's point, not an
  address: 109 Castilla y León centres sit at one Valladolid point): `stack`;
- it lies more than 10 km from the register's municipality's point and nearer
  another municipality's point, and CartoCiudad's entrance nearest it
  (`reverseGeocode`, cached by point) is in another municipality, or there is none:
  `far`. Large municipalities pass this check (Madrid's outskirts, León's
  villages): their nearest entrance is theirs.

CartoCiudad's answers in another municipality are never taken
(`stats.geocode.otherMunicipality`): the page stays where the register says, at
its municipality's point.

**Cache, volume and resuming.** Every answer is cached in `directory.geocode_cache`
(provider `cartociudad`, keyed `es:<INE>|<type>|<name>|<number>|<postcode>`; the
reverse lookups under `cartociudad-reverse`), written as it comes, two hundred at
a time: a run stopped midway (a redeploy, a timeout) loses at most the last batch,
and the next run goes on from there. A weekly run asks only for new or changed
addresses (a few hundred); an address found nowhere is asked again after 90 days.
Four requests at a time; a 429 or a server error is retried with a backoff; after
ten failed addresses in a row the service is taken as down, the run stops asking,
says so in `stats.sourceErrors.cartociudad` and exits `3`, and the centres it did
not ask for keep the point they have. `--geocode-limit <n>` (`ETL_ES_GEOCODE_LIMIT`)
asks for at most `n` addresses, in the order of their keys (province by province):
the others keep their point, and the next run, which never skips while addresses
are pending (`stats.geocode.pending`), goes on.

**Measured on the live sources (2 December 2026).** Of 114,942 centres, the
regional lists place 28,001 (Madrid's centres 10,298 of the 10,344 joined, its
pharmacies 2,958 of 2,959, Castilla y León 7,273 of 7,640, Navarra 560 of 561,
Catalonia's pharmacies 3,288 of 3,288 and dental clinics 3,624 of 3,629; 420 set
aside: 199 Castilla y León and 28 Madrid points in stacks, 177 far points whose
entrance is elsewhere, 16 in another municipality, mostly Madrid centres the list
puts in Rivas-Vaciamadrid or Getafe). The other centres have 68,042 distinct
numbered addresses (about 77,800 centres; about 9,100 have no number). A dry run
asking CartoCiudad for 4,000 of them (Álava and Albacete entirely, then part of
Alicante) found 3,170 at the address and 300 on the street (86.8%), 515 nowhere and
15 only in another municipality, at 5.7 addresses a second (706 s; a random sample
of 400 across Spain: 89%, 6.4 a second). The first run therefore asks for some
64,000 addresses for **about three hours** (2.3 to 3.3 h at the rates measured),
and about 95,500 centres (83%) end with a point: 28,001 from the lists, about
67,500 from CartoCiudad. A cross-check of 278 list points against CartoCiudad's
entrance of the same address: median 0 m, 90th percentile 31 m (Castilla y
León's: median 13 m, 90th percentile 500 m).

### Guards

Per extract (`checkEsSource`): quarantine within 1%, floors of lines and centres
(C1 50 and 30, C2 1,000 and 100, E 300 and 30, RESES 1,000 and 300; never approvable), and at most 5%
more or fewer centres and 15% more or fewer bytes than the last successful run
that read it (approvable). An extract that cannot be fetched, read or pass its
floors is left out and keeps its centres (its centres are not counted missing);
the run imports the others and exits `3`. After staging (`checkEsPlaces`): 99% of
the sites in their municipality and 98% at a point (approvable). Then the
breakers on Spain's own pages, as everywhere. A run that left an extract out
never makes the next one skip unchanged files.

Per point list: a file under 100 bytes, one that cannot be read (its header is
not the list's), or one giving fewer than half the points it gave in the last
run that read it is left out (`stats.sourceErrors.<list>`, exit `3`): the centres
it would place keep the point they have. A run that left a list out, or left
addresses to geocode, never makes the next one skip. An approval (`--approve`)
holds for the same REGCESS extracts; the point lists (Madrid's change daily) may
differ.

### Schedule and monitoring

The scheduler runs `etl:es $ETL_ES_SCHEDULE_ARGS` every Monday at 08:30 UTC,
after Czechia's import (`docker/crontab`; one advisory lock for every import).
Madrid's lists change every week, so a weekly run no longer skips: it runs in
about two minutes and asks CartoCiudad only for new or changed addresses. The
first run with points (release task `329-es-points`, failed like every Spanish
import from 1 December 2026 until #343, then `343-es-reimport`) holds the
imports' lock for about three hours while it asks for some 64,000 addresses: a Monday import that
starts meanwhile exits as for any other import running. Alert on exit codes 1, 2
and 3 and on the import age: the extracts are monthly, and the age of the last
`succeeded` run can reach five weeks when nothing changes; alert above 40 days.

```sql
-- Spain's last runs: status, per-extract counters, placement and totals.
SELECT id, status, finished_at, stats -> 'sourceErrors' AS errors, stats -> 'staged' AS staged,
	jsonb_object_agg(k, v -> 'counters') AS counters, stats -> 'totals' AS totals
FROM directory.etl_runs, jsonb_each(coalesce(stats -> 'sources', '{}')) AS s (k, v)
WHERE source = 'es' GROUP BY id ORDER BY id DESC LIMIT 5;

-- Where the centres' points come from (#329): by source and precision.
SELECT geo_source, geo_precision, count(*) FROM directory.sites
WHERE source LIKE 'es-regcess-%' AND removed_at IS NULL GROUP BY 1, 2 ORDER BY 3 DESC;

-- Days since the extracts last changed and were imported (alert above 40).
SELECT max(finished_at) AS last_import, extract(day FROM now() - max(finished_at))::integer AS age_days
FROM directory.etl_runs WHERE source = 'es' AND status = 'succeeded';
```

### Measured run of Catalonia's lists (#374, files of 2 and 3 December 2026)

Laptop, local PostGIS 17, as `apercura_etl`: the live extracts and lists imported by
origin/main (bb714ad3, `--geocode-limit 0`), whose own dry run then changed nothing
(0 of 114,942 pages), then a dry run of this change on the same files:

|           |                                                                                                                                                                                |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| RESES     | 6,883 lines, 1,051 care homes (974 assisted residences, 77 residential homes), 5,832 other services left out, 0 quarantined, 51 shared numbers left out                        |
| Directory | 1,050 care homes read; 1,049 joined, 1,010 at its point, 39 set aside as `far` (points tens of kilometres from their municipality: CartoCiudad asks for their address instead) |
| Phones    | 75 REGCESS centres given the phone their register lacks (20 pharmacies, 55 dental clinics), 49 care homes given the directory's; sites with a phone 95,460 → 96,546            |
| Pages     | 1,051 added (115,993 in all, every one in its municipality), 75 of 114,942 existing pages changed (0.07%), none unpublished; both breakers pass                                |

What the Catalan lists add over REGCESS in Catalonia (15,271 centres): REGCESS
already holds the pharmacies (3,322) and dental clinics (3,752) that the
Generalitat lists (3,306 and 3,683 join on their regional code); the lists add their
points (already used since #329) and the phones of 24 pharmacies and 90 clinics the
register gives none (75 taken: for the others the list's number is not a valid one or
a chain's, or the centre's point is set aside). The care homes are new places.

### Measured run (extracts of 26 November 2026)

Laptop, local PostGIS 17, fresh database, the real extracts (downloaded once) and
the IGN's API (the run quoted in the pull request):

|           |                                                                                                                                                                                                             |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duration  | places 41 s (download included); dry run 72 s (parse 2 s, read models 36 s), peak RSS 0.64 GB                                                                                                               |
| Lines     | C1 929 (881 imported), C2 119,577 (91,525), E 40,541 (22,389); 0 quarantined                                                                                                                                |
| Centres   | hospitals 881 · health centres 3,097 · local surgeries 9,920 · doctors' practices 12,366 · other professionals' 30,410 · polyclinics 12,892 · dental clinics 22,840 · pharmacies 22,389 (114,795)           |
| Listings  | dentistas 22,856 · farmacias 22,389 · centros-de-salud 13,017 · policlinicas 12,892 · fisioterapeutas 9,790 · psicologos 8,469 (7,061 by name) · otros-profesionales-sanitarios 5,051 · podologos 4,620 · … |
| Phones    | 95,293 sites with a number; 6,166 shared numbers left out (11 + 5,592 + 563)                                                                                                                                |
| Sites     | 114,795, all in their municipality; 114,778 at their municipality's point, 17 without one                                                                                                                   |
| Indexable | 114,795 centre pages; 8,178 indexable listing pages of 28,159                                                                                                                                               |
| Places    | 19 communities and cities, 52 provinces, 8,132 municipalities                                                                                                                                               |

### Local development

```sh
bun run etl:es --source-dir packages/etl/fixtures/es --offline   # synthetic data
bun run --cwd packages/etl fixtures:es                           # regenerate the fixtures
```

`packages/etl/fixtures/es` holds **synthetic** extracts in the register's exact
format (`centros_C1.xlsx`, `centros_C2.xlsx`, `centros_E.xlsx`) and the two IGN
collections (`ign-unidades-administrativas.json`, `ign-nucleos.json`: five
communities, six provinces and eleven municipalities with their real codes and
capital points, el Brull without one), generated deterministically by
`packages/etl/fixtures/generate-es.ts`: made-up centres and professionals (codes
in the sequence 9xxxxx, above the register's), made-up streets, e-mails, faxes,
web addresses, regional codes and dates (to check they are never stored), a
chain sharing a number, a placeholder number, and rows of types left out above
the line floors. Never commit real rows. The anchors the end-to-end tests use
(`ES_ANCHORS`): `1328900001` Clinica Dental Ejemplo Centro, `1328900002` a health
centre, `1328900003` a pharmacy, `1328900004` a public hospital, `1328900005` a
cardiology practice, `1328900006` a psychologist listed by name, `1328900007` a
local surgery, all in Madrid; `1328900008` a practice named after a made-up
doctor, objected to in the integration test. `test/es-integration.test.ts`
imports them next to the French and Czech fixtures: the other markets untouched
both ways, nothing unneeded stored, placement by INE code (province fallback, a
municipality without a point), read models, idempotence, a dry run, an
unreadable extract left out, absences, objections, the breaker and `--approve`.

## Italy

`etl:it` builds Italy's directory (`/it`) from the open data of the Ministry of
Health (issue #150, [ADR 0002](./adr/0002-multi-country.md#italy-it)).
Everything above about roles, ownership, the outbox and `--approve` applies, and
the per-list behaviour is Austria's; this section says what differs.

```sh
bun run etl:places --country it   # once (etl:it does it on its first run), then each January
bun run etl:it                    # weekly (the shop lists are daily, the hospital beds yearly)
bun run etl:it --sources farmacie # some lists only
bun run etl:it --dry-run          # everything, then roll back
bun run etl:it --approve=<run_id> # accept what a blocked run reported
```

An Italian page is a **place, never a person**: a pharmacy (with its branches
and dispensaries), a parapharmacy, a hospital or an accredited private clinic.
No individual health worker is listed: FNOMCeO's Albo unico forbids commercial
reuse, and the regional open lists of family doctors (on dati.gov.it, for
instance) are not imported, by choice
([`docs/data-requests/it.md`](./data-requests/it.md)). A pharmacy's company
name often names its pharmacists (`FARMACIA ESEMPIO S.N.C. DEI DOTT.RI …`): the
page prints the place's own name without them (below). A sole trader's pharmacy
may still carry a name: the article 14 notice is on `/it/privacy`, and an
objection removes the page.

### Sources

Verified on 26 November 2026 on each publisher's page. The ministry's three
lists are under the **Italian Open Data Licence v2.0** (the licence field of
each dataset page), ISTAT's boundaries under **CC BY 4.0**; their attribution is
printed on every page and on the data sources page (`/it/dati`) and kept in
`italy.registries` (`packages/core/src/country/it.ts`).

| List (`--sources`)                                    | Distribution                                                                                                                                                                 | Format, update                                                                                                                                                                                                                                                        |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Farmacie (`farmacie`)                                 | the current CSV of `https://www.dati.salute.gov.it/it/dataset/farmacie/`, named by the page's JSON twin `…/page-data/it/dataset/farmacie/page-data.json` (`field_listafile`) | `FRM_FARMA_5_<YYYYMMDD>.csv` (also JSON and XML), a new file every day; one line per period of validity of a pharmacy, branch or dispensary (59,309 lines on 26 November 2026)                                                                                        |
| Parafarmacie (`parafarmacie`)                         | the current CSV of `…/it/dataset/parafarmacie/`, the same way                                                                                                                | `FRM_PFARMA_7_<YYYYMMDD>.csv`, daily, the same format (13,938 lines)                                                                                                                                                                                                  |
| Posti letto per struttura ospedaliera (`posti-letto`) | the current CSV of `…/it/dataset/posti-letto-struttura-ospedaliera-{year}/`, last year's first, then each year down to 2023 (`IT_HOSPITAL_BEDS_YEAR`)                        | `Posti letto per struttura ospedaliera_2023.csv`, published 29 July 2025, beds on 1 January 2023; Latin-1, CRLF; one line per facility and area of care (`ACUTI`, `RIABILITAZIONE`, `LUNGODEGENZA`), 1,798 lines; names padded and cut at 40 characters by the source |
| ISTAT boundaries                                      | `https://www.istat.it/storage/cartografia/confini_amministrativi/generalizzati/2026/Limiti01012026_g.zip`                                                                    | "Confini delle unità amministrative a fini statistici al 1° gennaio 2026", generalized version: a ZIP of about 10 MB, three polygon shapefiles in WGS 84 / UTM 32N (EPSG:32632): `Reg`, `ProvCM` (`COD_UTS`), `Com` (`PRO_COM_T`); places import only, yearly         |

The portal renames the shop files every day and publishes the hospital bed
counts as one dataset per year, so the run reads each list's current file from
its dataset page and **throws when the page's licence field is not the IODL
2.0** (`resolveItSourceUrl` in `src/sources/it/portal.ts`): a changed licence
never goes unnoticed. `ETL_IT_FARMACIE_URL`, `ETL_IT_PARAFARMACIE_URL` and
`ETL_IT_POSTI_LETTO_URL` pin a file, `ETL_IT_PORTAL_URL` overrides the portal
and `ETL_IT_PLACES_URL` the boundaries (next January's).

**Licences.** Every page and the data sources page print the ministry's line
with the date of its data: "Fonte: Ministero della Salute, Farmacie, IODL 2.0,
aggiornato al 26 novembre 2026" (the `Last-Modified` of the file the last
Italian import read, else the day of that import: `italianAttribution` in
`apps/web/src/lib/market.ts`), in Italian whatever the interface. ISTAT's legal
notes say "Salvo diversa indicazione, tutti i contenuti pubblicati su questo
sito sono soggetti alla licenza Creative Commons – Attribuzione – versione 4.0";
the line is "Fonte: Istat, Confini delle unità amministrative a fini statistici
al 1° gennaio 2026, CC BY 4.0 (centroidi dei comuni calcolati da Apercura)".

**Format.** Semicolon-separated, double-quoted where a value holds a semicolon,
with HTML entities in some names (`&amp;`) and decimal commas in the
coordinates. The pharmacies' list mixes UTF-8 and Latin-1 lines and holds some
UTF-8 text read twice (`LibertÃ `): the parser decodes it line by line
(`decodeLines`) and repairs it (`repairMojibake`, `src/sources/it/ministry.ts`).
The hospital file has no coordinates, no CAP and no phone; none of the
ministry's lists publishes a phone number.

### Regional lists (#331)

Seven open lists of regions and autonomous provinces, read beside the ministry's,
give Italy what the ministry does not publish: outpatient clinics, labs, nursing
homes, consultori and the other places of the health service, and the first
phones. Each licence was verified on 2 December 2026 on its publisher's page (and
on dati.gov.it, which harvests it); a list whose licence is not open is not read
(Lombardy's nursing homes and consultori: the licence field is empty on the
region's portal, [`docs/data-requests/it.md`](./data-requests/it.md)).

| List (`--sources`)                                                                    | Publisher, licence as the publisher's page states it                                                                                                                 | Read                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Strutture sanitarie pubbliche (`piemonte-strutture`)                                  | Regione Piemonte, via the regional catalogue (smartdatanet.it, `"license": "CC BY 4.0"`; dati.gov.it "Creative Commons Attribuzione 4.0 Internazionale (CC BY 4.0)") | `https://api.smartdatanet.it/api/Sanita_arpe_strutture_pubbliche_22166/download/22166/all`: `;`, quoted, UTF-8; one line per structure (STS.11 and HSP.11), 1,605 lines; places of their own, the hospitals left to the ministry's list                                |
| Unità Produttive sanitarie private - Strutture non ospedaliere (`piemonte-residenze`) | Regione Piemonte, the same                                                                                                                                           | `…/Sanita_arpe_up_private_non_ospedaliere_22122/download/22122/all`: one line per production unit (3,701); a structure with a residence for the elderly (RSA, RAF, R.A., R.A.A., R.A.B.) is a nursing home, at the site most of its units are at                       |
| p_bz-Health WFS (`bolzano`)                                                           | Provincia autonoma di Bolzano (data.civis.bz.it "Creative Commons CCZero", resources `https://creativecommons.org/publicdomain/zero/1.0/`)                           | `https://geoservices1.civis.bz.it/geoserver/p_bz-Health/ows` (WFS 1.1.0, five layers in one GetFeature, GeoJSON, ETRS89 / UTM 32N): rest homes, family counselling centres and health districts are places; the pharmacies' and hospitals' points go to the ministry's |
| Strutture sanitarie pubbliche e accreditate (`trento`)                                | Azienda Provinciale per i Servizi Sanitari (dati.trentino.it "Creative Commons Attribution 4.0", `cc-by`)                                                            | `https://servizi.apss.tn.it/opendata/SANSTRUT001.csv`: `,`, quoted; one line per structure and kind of care (258), phone and point; `Last-Modified` 12 April 2021, which every page prints; its hospitals' phones go to the ministry's                                 |
| Elenco Strutture di Ricovero (RIC) (`lombardia-ricoveri`)                             | Regione Lombardia (dati.lombardia.it "Creative Commons 1.0 Universal (Public Domain Dedication)", `CC0_10`)                                                          | `https://www.dati.lombardia.it/api/views/bxt2-8ckt/rows.csv?accessType=DOWNLOAD`: one line per hospital site (191), quarterly; phones only                                                                                                                             |
| Farmacie (`toscana-farmacie`)                                                         | Regione Toscana (dati.toscana.it "Creative Commons Attribution", `cc-by`; dati.gov.it resource `http://creativecommons.org/licenses/by/4.0/it/`)                     | `http://www301.regione.toscana.it/bancadati/farmacie/index.csv`: `\|`-separated, `NULL` for none (1,167 lines, 1,015 phones); phones only                                                                                                                              |
| Registro delle strutture sanitarie private accreditate (`calabria`)                   | Regione Calabria (dati.regione.calabria.it "Creative Commons Attribution 4.0", `CC-BY-4.0`)                                                                          | the CSV of `…/dataset/registro-delle-strutture-sanitarie-private-accreditate`: `;`, Windows-1252, an address sometimes on two lines (515 lines); `Last-Modified` 22 December 2022; its case di cura's phones go to the ministry's                                      |

A regional list's address can be pinned with `ETL_IT_<ID>_URL`
(`ETL_IT_TOSCANA_FARMACIE_URL`). Each is credited on the pages it builds or
completes ("Fonte: Regione Toscana, Farmacie, CC BY 4.0, aggiornato al …", dated
by its own file: `italianSourcesOf`), and listed on `/it/dati`. A list left out
of a run (unreachable, unreadable, failing its floors) keeps its places, as the
ministry's do, and the ministry's places it gave a phone keep that phone
(`keepPhone`).

**Kinds.** `src/sources/it/regional.ts` reads a structure's kind from its type
and its name (`piemontePublicKind`, `trentoKind`, `calabriaKind`): outpatient
clinics, Case della Comunità and health districts (`IT_OUTPATIENT`,
`poliambulatori`), labs and sampling points (`IT_LAB`, `laboratori-analisi`),
nursing and rest homes (`IT_NURSING_HOME`, `rsa`), consultori
(`IT_FAMILY_COUNSELLING`, `consultori`), mental health centres and their day
centres (`IT_MENTAL_HEALTH`, `salute-mentale`), addiction services
(`IT_ADDICTION`, `serd`), guardia medica (`IT_OUT_OF_HOURS`, `guardia-medica`),
rehabilitation centres (`IT_REHABILITATION`, `centri-riabilitazione`) and
hospices (`IT_HOSPICE`, `hospice`); the list's type is shown on the page
(`source = 'tipo-struttura'`). **Left out**: hospitals (the ministry's),
offices and services that see no patient (prevention departments, veterinary
services, forensic medicine, operations centres, home-care offices,
vaccination points), and the homes of vulnerable people (minors' communities,
psychiatric residences and supported flats, therapeutic communities, disability
homes, Calabria's HIV and SLA residences), whose address is no patient's way in
(`stats.sources.{list}.skipped`: `out of scope`, `hospital`).

**Strict matches** (`src/sources/it/enrich.ts`). A regional line about one of
the ministry's places gives it a phone or a point only on a strict match, never
to another place: by the code both lists share (Lombardy's `COD_STRUTTURA` is
the HSP.11 code; a hospital of several sites takes the phone of the site at its
own address, else none), else by name and address one to one: the same region
and municipality, streets with the same words and a house number in common,
and names that share a word of their own (without kind, company form, titles
or town; a name of no word of its own, "Ospedale Silandro", "Lagundo", is told
by its address), and no other line or place matching. `stats.enrichment.{list}`
counts lines, matches by code and by name and address, unmatched and ambiguous
lines, phones and points given; the place credits the list (`source = 'fonte'`,
its registry id).

**Minimisation.** Never read: managers and operators (`SOGGETTO_GESTORE`), the
certified e-mails (`PEC`), Trento's e-mail addresses (which name staff), VAT and
tax codes (`PARTITA_IVA`, `CF_EG`, `PIVA_EG`), Lombardy's e-mails. A mobile
number (`3…`) is never kept (`regionalPhone`). A private facility's name loses a
title and the person after it, as a pharmacy's does ("Laboratorio Analisi
Cliniche Dr. … s.r.l." → "Laboratorio Analisi Cliniche"); a public structure or a
home named after a person keeps the name. Calabria's register publishes no code:
a facility's key is ten hexadecimal digits of the SHA-1 of its name, address
and town (`calabriaKey`), one page per facility listed under several types.

**Places and points.** Piemonte's, Trento's and Bolzano's places are placed by
their ISTAT code (Trento's three municipalities merged since 2021 by the code of
the one they joined); Calabria's by name in the region (`calabriaTown` writes
the register's spellings the ISTAT way: "Reggio Calabria" is "Reggio di
Calabria", "Cariati Marina" a hamlet of Cariati), else in their province (the
local health unit's, `ASP`). Bolzano's and Trento's places are at their own
point at address precision (CC0 and CC BY 4.0, no OpenStreetMap issue), and so
are the ministry's pharmacies and hospitals Bolzano or Trento strictly matched;
the others stay at their municipality's point.

**Measured** (dry run of 2 December 2026 on the ten live lists, over an import
of the ministry's three of the same day):

| List                 | Lines | Places | Lines about the ministry's places                                                                    |
| -------------------- | ----- | ------ | ---------------------------------------------------------------------------------------------------- |
| `piemonte-strutture` | 1,605 | 827    | (199 hospital lines and 579 out of scope left out)                                                   |
| `piemonte-residenze` | 3,701 | 704    |                                                                                                      |
| `bolzano`            | 334   | 159    | 175 (158 pharmacies, 17 hospitals): 113 matched by name and address (64.6%), 1 ambiguous; 113 points |
| `trento`             | 258   | 140    | 15 hospitals: 9 matched (60%); 9 phones and 9 points                                                 |
| `lombardia-ricoveri` | 191   | 0      | 191 (186 with a phone): 168 matched by code (88.0%); 163 phones                                      |
| `toscana-farmacie`   | 1,167 | 0      | 1,167 (1,015 with a phone): 603 matched by name and address (51.7%), 5 ambiguous; 542 phones         |
| `calabria`           | 515   | 369    | 29 case di cura: 15 matched (51.7%); 13 phones                                                       |

2,199 new pages (outpatient clinics 561, labs 140, nursing homes 933,
consultori 184, mental health 152, addiction services 68, guardia medica 74,
rehabilitation 61, hospices 26), all indexable; 1,545 new listing pages (235 of
them indexable); 840 of 28,986 existing pages change (2.90%: the phones, points
and credits), none unpublished; 30,942 of 31,185 sites placed in their
municipality (99.22%); 1,248 sites with a phone (4.0% of Italy's pages, so
Italy's texts still promise no call: [public-site.md](./public-site.md)).
Release task `331-it-reimport` re-imports Italy once on deploy, without
approval: every breaker stays under its threshold. It failed like every Italian
import from 1 December 2026 until #343, so `343-it-reimport` runs it again: over
the import production made on 30 November, 2,199 new pages and 1,370 of 28,986
pages changed (4.73%: #291's names and #331's lists), none unpublished.

### Identifiers

Each list is its own identifier scheme (a list that fails keeps its rows), and
the page URL ends with its key after a letter naming the list
(`/it/struttura/{name}-{key}`, `/it/struttura/farmacia-esempio-f9000001`; a
reference is `it:f9000001`):

| Scheme       | URL key       | Key                                                                                                                               |
| ------------ | ------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `IT-FARM`    | `f12345`      | the ministerial pharmacy code `cod_farmacia` (a number)                                                                           |
| `IT-PFARM`   | `p002112`     | the parapharmacy's logistic-site code `codice_identificativo_sito`, six digits                                                    |
| `IT-HSP`     | `s010030`     | the facility code of the HSP.11 model `Codice struttura`, six digits (the region's three first)                                   |
| `IT-PIE-STS` | `t040517`     | Piemonte's structure code of the STS.11 model (`cod_struttura`), six digits                                                       |
| `IT-PIE-UP`  | `r670812`     | Piemonte's structure code of a private residence's units (`cod_struttura`), six digits                                            |
| `IT-TN`      | `n010601`     | Trento's structure code (`COD_STRUTTURA`), six digits                                                                             |
| `IT-BZ`      | `br46686`     | Bolzano's layer letter (`r` rest home, `d` health district) and feature `ID`, or `c` and a consultorio's STS.11 code (`bc1t7900`) |
| `IT-CAL`     | `c0a1b2c3d4e` | ten hexadecimal digits of the SHA-1 of a Calabrian facility's name, address and town                                              |

A place has one site, its address, and one activity. The owner's VAT number is
never used as a key (nor read: below).

### Minimisation and what is left out

- Read from a pharmacy's line: `cod_farmacia`, `indirizzo`,
  `descrizione_farmacia`, `cap`, `cod_comune`, `comune`, `frazione`,
  `sigla_provincia`, `cod_regione`, `data_inizio_validita`,
  `data_fine_validita`, `codice_tipologia`, `latitudine`, `longitudine`; from a
  parapharmacy's: `codice_identificativo_sito`, `sito_logistico`, the address,
  municipality, province and region codes, the validity dates and the
  coordinates. **Never read into a row, so never stored**: the owner's VAT
  number (`p_iva`, `partita_iva`), which for a sole trader identifies the
  person, and the local health unit's code (`cod_farmacia_asl`). Quarantined
  lines keep their code only (never a name).
- **History.** The shop lists keep one line per period of validity: the line
  open on the run's day (`--as-of`, default today in Rome) is kept, the most
  recent if two are; closed lines and lines not yet open are counted in
  `stats.sources.{list}.skipped` (`closed`, `future`, `duplicate open line`).
- **Pharmacy types** (`codice_tipologia`): 1 ordinaria, 2 succursale, 3
  dispensario, 4 dispensario stagionale. Every type is a pharmacy's page (the
  `farmacie` listing); a type other than 1 is shown on it
  (`source = 'tipologia'`).
- **Hospitals.** One page per facility code; its lines' beds are summed per
  area of care (`source = 'disciplina'`, "Acuti (250 posti letto)") and its
  facility type is shown (`source = 'tipo-struttura'`). Type `5.1` "Casa di cura
  privata accreditata" is an accredited private clinic (`IT_CLINIC`, listing
  `case-di-cura`); every other type (hospital trusts, directly run hospitals,
  university hospitals, IRCCS, classified hospitals, research bodies) is a
  hospital (`IT_HOSPITAL`, listing `ospedali`).
- **Names.** `pharmacyNameIt`, `parapharmacyNameIt` and `hospitalNameIt`
  (`src/sources/it/names.ts`) print the place's own name: the company form and
  what follows it, and a title (`DOTT.`, `DR.SSA`) with the name after it, are
  left out, the name is cased the Italian way (`Università`, `Sant'Anna`;
  a preposition with its article or a conjunction a name capitalises with its
  other words in lower case, `Farmacia delle Pelagie`, but not `Di`, `De`, `Da`
  or `Dal…`, which begin surnames, #356), and
  "Farmacia" is added when a pharmacy's name does not say it. The published
  name is **never stored**, not even as the "source" name;
  `stats.sources.{list}.counters.namesShortened` counts the shortened names. A
  hospital named after a person keeps the name ("Casa di Cura Prof. …").
- **Hospital names cut at 40 characters.** Every ministry dataset that names a
  hospital (beds per facility or per site, the local health units' hospitals,
  the hospital trusts) holds the HSP.11 name in 40 characters, so about 100
  names lose their end ("FONDAZ.IRCCS CA' GRANDA - OSPEDALE MAGGI"); no open
  list gives them whole. `hospitalNameIt` writes out the abbreviations
  (`FONDAZ.`, `IST.`, `NAZ.`, `OSP.`, `AZ.`, `P.O.`, `A.O.`, `A.O.U.`, …;
  `expandHospitalName`) and, for a name that fills its field, completes the cut
  word (`completeCutName`): from the municipality when the last words begin it
  ("… - MILAN" in Milano), from an earlier word of the name, from a word
  hospitals' names end in ("MAGGI" → "Maggiore", agreeing "Privato" or
  "Privata" with the word before), or from the most frequent word of the file's
  uncut names it begins. A cut word of three letters or more that none of them
  completes is kept as it is, since it is often whole ("Villa Laura"). One of
  one or two letters goes, with the separators and particles it leaves
  dangling; an unclosed bracket or quotation mark goes too.
  `stats.sources.posti-letto.counters.namesCut` counts them.
- A renamed place takes the slug of its new name. Its URL still ends with the
  same key, so the old address resolves and redirects (308) to the new one.
  The import's role may not write slugs: it asks
  `directory.follow_renamed_slugs` (migration 0053, see
  [Database roles](#database-roles)).
- **Closed shops.** A shop's closing is its line's `data_fine_validita`, which
  the run reads (above); the lists carry no other status. On 1 December 2026,
  7,161 parapharmacies were open in the ministry's file, against 4,107 in the
  trade's count (Assosalute, April 2025; plus 525 supermarket "corners"). About
  160 open lines share their address with another open line in the same
  municipality, often a later holder of the same shop. They are kept, because
  a shopping centre can hold two, but some are closed shops that the ministry
  never ended. The file ends about 330 lines a year, so closings are recorded,
  if late. A sample of 20 open lines checked on the web (1 December 2026)
  found 13 shops trading, 2 most likely closed (one replaced by another shop
  under the same VAT number, one sole trader's business ceased) and 5 with no
  sign either way: roughly 10% to 35% closed. The rest of the gap is
  definitional: the ministry lists every shop authorised to sell
  non-prescription medicines, supermarket corners included (at least 300 open
  lines are named after a chain: Conad, Coop, Auchan…), which the trade counts
  apart. Nothing in the file tells a closed shop from an open one, so none is
  filtered.
- GDPR objections: the lines of a suppressed code are dropped while parsing
  (`stats.suppressedLines`), and the purge of #116/#118 runs in the merge, as in
  the other markets.

### Places and precision

Places (`directory.places`, `country = 'IT'`), from ISTAT's boundaries,
imported once (the first `etl:it`, or `etl:places --country it`) and again each
January:

- **regions**: the 20 regions (`COD_REG`, `12` Lazio). Italy's listings exist
  per region too, like the UK's (migration `0028_it_market`):
  `/it/farmacie/lazio`. The ministry's lists write a region as ten times its
  code (`120`), and the autonomous provinces of Bolzano and Trento as `041` and
  `042` (`itRegionOfMinistryCode`);
- **departments**: the 110 provinces, metropolitan cities and free municipal
  consortia (`COD_UTS`, `058`, `258`);
- **communes**: the 7,896 municipalities (`PRO_COM_T`, `058091`), a slug unique
  within the province (`-{code}` on a collision): `/it/farmacie/roma/roma`. No
  arrondissements.

Names are in Italian: a bilingual name keeps its Italian part ("Bolzano/Bozen"
→ "Bolzano"), and the province of Aosta, which ISTAT names like its region,
takes its capital's name. A municipality's point is an interior point of its
largest ring: its centroid when inside, else the middle of the widest stretch
of the ring on the centroid's latitude (a crescent-shaped or coastal
municipality), transformed from EPSG:32632 to WGS 84 in PostGIS
(`interiorPoint`, `src/sources/it/places.ts`). Provinces and regions take the
centre of their municipalities.

**Coordinates.** The ministry says on both shop datasets: "Alcune coordinate
geografiche pubblicate sono state reperite tramite © OpenStreetMap
contributors". OpenStreetMap's data are under the ODbL, a share-alike licence,
and the lists do not say which points came from it, so **by default the import
does not use the lists' coordinates**: every site is located at its
municipality's point, `geo_precision = 'city'`, `geo_source = 'centroid'`, no
map pin, and distances on Italian pages are approximate. `--register-coordinates`
(or `ETL_IT_REGISTER_COORDINATES=1`) keeps them at address precision
(`geo_source = 'source'`); 18,941 of the 20,779 open pharmacies and 7,129 of the
7,179 open parapharmacies have one (`stats.sources.{list}.counters.withPoint`),
the hospitals none. Switching it moves nearly every pin, so the
page-modification circuit breaker blocks the run until it is approved, and a run
with the other setting never counts as unchanged. **This is an open decision
for the operator** ([ADR 0002](./adr/0002-multi-country.md#italy-it)).

A site is placed (`stageIt` in `src/merge-it.ts`):

1. in the municipality of the list's ISTAT code;
2. else (a code ISTAT no longer lists: a merged or renumbered municipality) in
   the only municipality of that name in the place's region;
3. else in the province of the list's abbreviation (`RM`): the province most
   sites with that abbreviation were placed in (ISTAT's places carry no
   abbreviation). Such a site has no location.

The municipality printed is ISTAT's name of the one the site is placed in, else
the list's; a pharmacy's hamlet (`frazione`) follows its street.

### Guards

Per list, before the merge (`IT_LIMITS` and `checkItSource` in
`src/guards.ts`), as Austria's:

- the file is between 2 KB and 200 MB and has the columns read (by header);
  otherwise the list is **left out**;
- at most 1% of its lines quarantined, and at least a floor of lines and places
  (farmacie 100 and 50, parafarmacie 20 and 10, posti-letto 10 and 5; never
  approvable): low, because the synthetic fixtures are small; on the real lists
  the change guards below protect a run once one has succeeded;
- at most 5% more or fewer places and 15% more or fewer bytes than the last
  successful run that read the list: otherwise **blocked** (approvable).

After staging (`checkItPlaces`): less than 99% of the sites placed in their
municipality (by code or name) or less than 98% located blocks the run
(approvable). After the merge, the circuit breakers and the orphan check apply
to Italy's own pages only. A list that cannot be fetched or read is left out
and keeps its rows (its places are not counted missing), and the command exits
with code **3**; when none can be read the run fails (`1`) and the pages stay as
they are; a breaker blocks it (`2`): review, then rerun with
`--approve=<run_id>` (same files only). Unchanged lists skip the run, but the
shop lists change daily, so a weekly run is rarely skipped.

### Schedule and monitoring

The scheduler runs `etl:it $ETL_IT_SCHEDULE_ARGS` every Monday at 09:30 UTC,
after the other imports (`docker/crontab`; one advisory lock for every import).
Alert on exit codes 1, 2 and 3 and on the import age, per market (the market
query of [Austria's monitoring](#schedule-and-monitoring) covers `it`) and per
list:

```sql
-- Days since each Italian list was last loaded (alert above 9), and its places then.
SELECT list, max(r.finished_at) AS last_loaded,
	extract(day FROM now() - max(r.finished_at))::integer AS age_days,
	(array_agg((r.stats -> 'sources' -> list ->> 'people')::integer ORDER BY r.id DESC))[1] AS places
FROM directory.etl_runs r
CROSS JOIN LATERAL jsonb_object_keys(r.stats -> 'sources') AS list
WHERE r.source = 'it' AND r.status = 'succeeded'
	AND NOT coalesce(r.stats -> 'sourceErrors' ? list, false)
GROUP BY list;

-- Italy's last runs: status, lists left out, placement, minimisation and totals.
SELECT id, status, finished_at, stats -> 'sourceErrors' AS left_out, stats -> 'staged' AS staged,
	stats -> 'sources' -> 'farmacie' -> 'counters' AS farmacie, stats -> 'totals' AS totals
FROM directory.etl_runs WHERE source = 'it' ORDER BY id DESC LIMIT 5;
```

The hospital bed counts are yearly: watch `etl_runs.files -> 'posti-letto' ->>
'resolvedUrl'` for a new year's dataset, whose counts may differ by more than 5%
and block the run until it is reviewed and approved.

### Measured run (files of 26 November 2026)

Dry run on a fresh database with the real files:

|           |                                                                                                                                                                                                 |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duration  | about 35 s                                                                                                                                                                                      |
| Lines     | farmacie 59,309 (38,418 closed and 112 not yet open skipped), parafarmacie 13,938 (6,755 closed, 4 not yet open), posti letto 2023 1,798 (1,044 facilities); none quarantined in the shop lists |
| Places    | 29,002: pharmacies 20,779 · parapharmacies 7,179 · hospitals 564 · accredited clinics 480; all indexable                                                                                        |
| Names     | 12,157 pharmacy, 3,147 parapharmacy and 190 hospital names shortened                                                                                                                            |
| Points    | 18,941 pharmacies and 7,129 parapharmacies with coordinates in the lists, not used (city precision)                                                                                             |
| Sites     | 29,002: 28,760 placed in their municipality (1,156 of them by name), 242 in their province only (municipalities merged since, e.g. Corigliano-Rossano); 28,760 located                          |
| Indexable | 29,002 place pages; 2,758 indexable listing pages of 10,402                                                                                                                                     |
| Places    | 20 regions, 110 provinces, 7,896 municipalities                                                                                                                                                 |

### Local development

```sh
bun run etl:it --source-dir packages/etl/fixtures/it --offline   # synthetic data
bun run --cwd packages/etl fixtures:it                           # regenerate the fixtures
```

`packages/etl/fixtures/it` holds **synthetic** lists in the ministry's exact
formats (`farmacie.csv`, `parafarmacie.csv`, `posti-letto.csv`: semicolons,
quoting, HTML entities, decimal commas, mixed encodings and padded columns) and
a small ISTAT archive (`istat-confini.zip`: the 20 regions, six provinces and
eleven municipalities with their real codes, as squares around their real
interior points), generated by `packages/etl/fixtures/generate-it.ts`: made-up
places, pharmacists named in made-up company names, streets that do not exist,
pharmacy codes from 9000001, parapharmacy codes from 900001 and hospital codes
from 990001 (above the real lists' ranges), and a made-up VAT number starting
with 999 on every line (to check it is never stored). Never commit real rows.
The anchors the tests use: `9000001` Farmacia Esempio in Roma
(`/it/struttura/farmacia-esempio-f9000001`), `9000003` a dispensary in
Fiumicino (hamlet Fregene), `9000006` placed by name, `9000007` in its province
only, `9000008` closed, `9000009` not yet open, `9000013` objected to in the
integration test, `900001` a parapharmacy, `990001` Ospedale Esempio and
`990003` an accredited clinic, both in Roma. `test/it-integration.test.ts`
imports them next to the French and Czech fixtures: the other markets untouched
both ways, nothing of the owners stored, placement (code, name, province, at
the municipality's centre), region listings, idempotence, the register's
coordinates only when asked, a dry run, a list left out, absences, objections,
the breaker and `--approve`.

## Germany

`etl:de` builds Germany's directory (`/de`) from the statistical offices' yearly
directory of hospitals and of prevention and rehabilitation clinics, from the
pharmacy lists of the Länder that publish one as open data (issue #152,
[ADR 0002](./adr/0002-multi-country.md#germany-de)), and from the Länder's lists of
care homes and hospices (#327, [below](#care-homes-hospices-and-berlins-pharmacies-327)), and the
doctors', dentists', psychotherapists' and physiotherapists' practices OpenStreetMap maps
(#376, [below](#practices-from-openstreetmap-376)). Everything above about
roles, ownership, the outbox and `--approve` applies; this section says what
differs.

```sh
bun run etl:places --country de   # once (etl:de does it on its first run), then yearly
bun run etl:de                    # monthly (the directory is yearly, the lists change as needed: unchanged files end the run)
bun run etl:de --dry-run          # everything, then roll back
bun run etl:de --approve=<run_id> # accept what a blocked run reported
```

A German page is a **facility**: a hospital site, a prevention or rehabilitation
clinic, a pharmacy, a care home, a hospice, or a practice OpenStreetMap maps. Germany's registers
of doctors and dentists are not open (the KBV's Bundesarztregister, the chambers' searches and
116117 forbid reuse; ADR 0002), so no page is a practitioner: a practice prints the name
OpenStreetMap gives it, even a person's, as the practice's name. The directory names facilities by
their operator's registered name; a page drops the legal form and prints the
site.

### Sources

Verified on 26 November 2026 on each publisher's page or metadata record.

| Source                                                                                                                                                          | Distribution                                                                                                                                                                                                                                                                                                                             | Format, update                                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Verzeichnis der Krankenhäuser und Vorsorge- oder Rehabilitationseinrichtungen (Statistisches Bundesamt, for the statistical offices of the Bund and the Länder) | `https://www.destatis.de/…/Downloads-Krankenhaeuser/krankenhausverzeichnis-3500100{yy}7005.xlsx?__blob=publicationFile` (2024: `…247005`); the joint portal's page `https://www.statistikportal.de/de/veroeffentlichungen/krankenhausverzeichnis` links the latest edition and holds a copy (`…/2026-06/krankenhausverzeichnis_24.xlsx`) | XLSX, 2.5 MB: ` KHV_2024` (2,758 hospital sites of 1,845 hospitals), `RHV_2024` (1,066 clinics), their record descriptions `DSB_KHV_2024`, `DSB_RHV_2024`; yearly (the 2024 edition came out in May 2026, updated 9 June 2026) |
| Gemeindeverzeichnis-Informationssystem GV-ISys: all politically independent Gemeinden with selected features (Statistisches Bundesamt)                          | `https://www.destatis.de/DE/Themen/Laender-Regionen/Regionales/Gemeindeverzeichnis/Administrativ/Archiv/GVAuszugQ/AuszugGV4QAktuell.xlsx?__blob=publicationFile` (always the latest fourth quarter)                                                                                                                                      | XLSX, 1.9 MB: Länder, government regions, Kreise, Gemeindeverbände and 10,953 Gemeinden with population, postcode of the seat and geographic centre; quarterly; places import only                                             |
| Apotheken in Thüringen (Thüringer Landesamt für Verbraucherschutz, through the GDI-Th)                                                                          | `https://www.geoproxy.geoportal-th.de/download-service/opendata/giz/apotheke.zip`; metadata `https://registry.gdi-de.org/id/de.th.csw/259ef2fc-1c82-40cc-99c6-f5b9b1d3dbeb`                                                                                                                                                              | Shapefile in a ZIP, 31 KB, ETRS89 / UTM 32N, 472 pharmacies; updated as needed (data of 14 July 2026)                                                                                                                          |
| Standorte der Apotheken im Land Brandenburg (Landesamt für Arbeitsschutz, Verbraucherschutz und Gesundheit, LAVG, through the LGB)                              | `https://ogc-api.geobasis-bb.de/datasets/apotheken/collections/apotheken/items?bulk=true&f=json` (OGC API Features); metadata `https://registry.gdi-de.org/id/de.bb.metadata/62474539-faa4-4d28-a7ab-74375cf826b4`                                                                                                                       | GeoJSON, 273 KB, longitude and latitude, 531 pharmacies; quarterly (revision of 19 October 2026)                                                                                                                               |

The edition's address embeds its reporting year, so `etl:de` tries, in turn, the
Destatis address of last year's and the year before's edition (a reporting
year's edition comes out about five months after it ends; the address of an
edition not out yet answers 404 at once), the latest edition the portal's page
links, then the portal's known copy. The edition is read from the worksheet
names (`KHV_2024`): one older than the last imported is refused (`khv.edition`,
never approvable), and `stats.sources.khv.edition` says which one a run read.
`ETL_DE_KHV_URL` (that address alone), `ETL_DE_KHV_INDEX_URL`,
`ETL_DE_KHV_MIRROR_URL`, `ETL_DE_APO_TH_URL`, `ETL_DE_APO_BB_URL` and
`ETL_DE_PLACES_URL` override them. Brandenburg's former ZIP
(`mugv.brandenburg.de/lua/gis/apotheke.zip`) no longer resolves.

**Licences and attributions** (`germany.registries`, printed on the data sources
page):

- Both Destatis files say "Vervielfältigung und Verbreitung, auch auszugsweise,
  mit Quellenangabe gestattet": credited "© Statistisches Bundesamt (Destatis),
  2026" (`DESTATIS_YEAR` in `packages/core/src/country/de.ts`, raised with the
  editions).
- Thuringia: CC BY 4.0, attribution "© GDI-Th" (the metadata record's
  `quelle`).
- Brandenburg: Datenlizenz Deutschland – Namensnennung – 2.0, attribution "©
  Landesamt für Arbeitsschutz, Verbraucherschutz und Gesundheit Brandenburg,
  dl-de/by-2-0 (Daten geändert)", with the licence's URL and the dataset's URI as
  the licence asks; the data page says what was changed (hospitals' pharmacies
  left out, placed in their Gemeinde, phone numbers normalised).

### Care homes, hospices and Berlin's pharmacies (#327)

Eight more lists, each a source of its own (left out on its own when it cannot be
read), verified on 2 December 2026 on each publisher's page or metadata record:

| Source (`--sources` id)                                                                                                              | Licence, as the publisher states it                                                                                                                                        | Format, date, rows                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Heimfinder NRW (MAGS NRW), the Kreis Viersen's OGC API mirror (`pfl-nw`)                                                             | open.nrw: "Lizenz: Datenlizenz Deutschland Namensnennung 2.0"; the mirror's capabilities: "keine, Datenlizenz Deutschland – Namensnennung – Version 2.0"                   | GeoJSON (WGS 84), updated daily from the WTG notifications; 2,388 entries at 2,212 addresses (the ministry's own API, `pfadwtg.mags.nrw`, serves an incomplete certificate chain and is not used) |
| Ausgewählte Pflege- und pflegeflankierende Angebote in Berlin (SenWGP), WFS layers `a_…_voll` (`pfl-be`) and `e_…_hospiz` (`hos-be`) | capabilities and ISO record: "Für die Nutzung der Daten ist die Datenlizenz Deutschland - Zero - Version 2.0 anzuwenden."                                                  | GeoJSON (UTM 33N); lineage "Fachverfahren TOPqw - 15.01.2026"; 262 care homes, 21 stationary hospices, keyed by their IK                                                                          |
| Einrichtungs- und Pflegeschulverzeichnis – Pflegefonds Brandenburg (LASV) (`pfl-bb`)                                                 | DCAT (data.europa.eu's harvest of GovData): `dl-zero-de/2.0` on both files                                                                                                 | CSV (UTF-8 with BOM, `;`, no header), "Stand: 31.12.2025"; 1,557 rows: 689 (semi-)stationary, 814 ambulant, 54 hospitals; no coordinates                                                          |
| Vollstationäre Pflegeeinrichtungen Hamburg (BAGSFI) (`pfl-hh`)                                                                       | capabilities: "Datenlizenz Deutschland Namensnennung 2.0, Quellenvermerk: Freie und Hansestadt Hamburg, Behörde für Arbeit, Gesundheit, Soziales, Familie und Integration" | GeoJSON (UTM 32N), monthly; 132 homes                                                                                                                                                             |
| Alten- und Pflegeheime in Thüringen (TMSGAF, GDI-Th) (`pfl-th`)                                                                      | ISO record: "Lizenz: Creative Commons BY 4.0 (https://creativecommons.org/licenses/by/4.0/deed.de) Namensnennung: "© GDI-Th""                                              | Shapefile in a ZIP (UTM 32N), files of December 2023 (record revised 2025-09-15); 331 homes                                                                                                       |
| Hospizstandorte und Hilfsangebote in Thüringen (Thüringer Hospiz- und Palliativverband, GDI-Th) (`hos-th`)                           | the same CC BY 4.0 statement                                                                                                                                               | Shapefile in a ZIP (UTM 32N), revised 2026-04-01; 145 entries, 13 stationary hospices and 37 ambulant hospice services among them                                                                 |
| Apothekenstandorte Berlin (SenWGP, LAGeSo's data), WFS `apotheken:apotheken` (`apo-be`)                                              | capabilities and ISO record: "Für die Nutzung der Daten ist die Datenlizenz Deutschland - Zero - Version 2.0 anzuwenden."                                                  | GeoJSON MultiPoints (UTM 33N), "Datenbestand des Landesamtes für Gesundheit und Soziales Berlin (LAGeSo), Stand 03.07.2024", not updated since; 702 pharmacies                                    |

`ETL_DE_APO_BE_URL`, `ETL_DE_PFL_NW_URL`, `ETL_DE_PFL_BE_URL`, `ETL_DE_HOS_BE_URL`,
`ETL_DE_PFL_BB_URL`, `ETL_DE_PFL_HH_URL`, `ETL_DE_PFL_TH_URL` and `ETL_DE_HOS_TH_URL`
override the addresses (`DEFAULT_DE_CARE_URLS`, `src/config.ts`).

- **Kinds**: `DE_CARE_HOME` (`/de/pflegeheime`, "Pflegeheim") is full-time
  residential care, short-term care included; `DE_HOSPICE` (`/de/hospize`) the
  stationary hospices and, in Thuringia, the ambulant hospice services
  (`hospiz`: `STATIONARY`, `AMBULANT`). Both are `MedicalOrganization` in the
  JSON-LD, never a person. Search aliases: Pflegeheim, Altenheim, Altenpflegeheim,
  Seniorenheim, Seniorenzentrum, Seniorenresidenz, Kurzzeitpflege, Hospiz…
- **Left out**: the ambulant services and day care (Tagespflege, Tagesstätte,
  Tages- und Nachtpflege: 342 of Brandenburg's 689 stationary rows, told by their
  names), whose names are often a person's; Brandenburg's hospitals (Destatis
  has them); the Thuringian hospice list's palliative wards (a hospital's), SAPV
  teams, self-help, bereavement and other groups (95 of 145); NRW's entries at the
  address of another (176, mostly a home's short-term care): one page per address,
  the home's, with `pflegeangebot` `SHORT_TERM` ("Kurzzeitpflege").
- **Minimisation** (ADR 0002, facilities never people): NRW's contact person
  (`ansprechpartner`, 2,270 rows), e-mail (872 look personal), fax, pictures and
  free places; Berlin's operator and association; Hamburg's e-mail, website,
  operator and places; Thuringia's personal e-mails and the operator's address
  are never read. A sole trader's "Inh. Vorname Name" ends no name (`careName`),
  and the legal form at the end of a name is dropped; HTML entities of the
  Heimfinder are decoded.
- **Keys**: Berlin's homes and hospices by their IK (`pbe`, `hbe`); NRW's by its
  address alone (`pnw`: the entries of one address are one home); the others
  derived from address and name (`pbb`, `phh`, `pth`, `hth`, `be`).
- **Dates** (#301): Berlin's pharmacies print "Stand 3. Juli 2024", Berlin's care
  lists 15 January 2026, Brandenburg's 31 December 2025, Thuringia's homes
  December 2023 and its hospices 1 April 2026 (`RegistrySource.asOf`). NRW's and
  Hamburg's lists are kept current by their publishers: the import's day is
  theirs.
- **Coverage**: `DE_LIST_STATES` files each list under its Land, so a search for
  a care home in Bayern says Bavaria is not covered yet and names Berlin,
  Brandenburg, Hamburg, Nordrhein-Westfalen and Thüringen, and the listings say
  the same (`Listing.careHomeCoverage`, `hospiceCoverage`, `pharmacyCoverage`).

**Not used**: the Bundes-Klinik-Atlas (reuse needs the G-BA's permission), the
KBV's and 116117's searches (and the 116117 API), InEK's site list, OpenStreetMap for
anything but the practices (#376: hospitals, pharmacies and care homes come from their
registers), and every per-person source. Saarland's open pharmacy list (CC BY 4.0, "© GDI-SL")
was digitised in March 2021 and its ids are row numbers: not imported, see
[`data-requests/de.md`](./data-requests/de.md).

### Practices from OpenStreetMap (#376)

No open register of German doctors exists: the KBV and the 17 Landesärztekammern were asked
for a licence on 3 December 2026 ([`data-requests/de.md`](./data-requests/de.md)), and their
searches and the 116117 API stay unused. Until then the doctors', dentists', psychotherapists'
and physiotherapists' practices come from OpenStreetMap, the source `osm` of `etl:de`
(`src/sources/de/osm.ts`).

- **Extract.** One Overpass API query per Land (its `ISO3166-2` boundary, `admin_level=4`), one
  after the other with a 5-second pause, each tried up to five times, with an exponential backoff (60, 120, 240, 480 s:
  the public server answers 502 and 504 when busy, and a 200 with a "runtime error" remark when
  it stops a query, read as a failure); a Land that still fails, or answers no
  practice, leaves the whole source out of the run, which keeps its pages. Selected:
  `amenity=doctors|dentist`, `healthcare=doctor|dentist|psychotherapist|physiotherapist`, with
  their tags and a way's or relation's centre (`out center tags`). Each answer is cut to the tags
  a page or the export reads (`name`, `amenity`, `healthcare`, `healthcare:speciality`, `addr:*`,
  `phone`, `contact:phone`, `website`, `contact:website`, `url`, `disused`, `abandoned`) and the
  sixteen are written as one file, `osm_de.json` (about 20 MB). Germany's planet file (4 GB,
  Geofabrik) is never downloaded: the production image has no osmium, and a streaming PBF parser
  would still need every way's nodes. `ETL_DE_OSM_URL` points the queries at other servers (a
  mirror, a self-hosted Overpass; comma separated, a retry goes to the next one). The public
  server is shared: sixteen queries a month stay far under its usage policy (10,000 queries and
  1 GB a day), but when busy it answers "at capacity" and asks automated users to back off, or
  to run their own instance. Each refusal is logged (`osm: DE-NW attempt 2 failed (… 502)`);
  if the source is left out month after month, set `ETL_DE_OSM_URL` to an Overpass server of
  your own. The other mirrors tried on 4 December 2026 (`overpass.private.coffee`,
  `overpass.kumi.systems`) answered errors.
- **Licence.** Open Database License 1.0, credited "© OpenStreetMap contributors, ODbL"
  (`germany.registries`, `de-osm`) on every practice's page, the practices' listings, the data
  page and the privacy notice.
- **Share-alike.** The practices are a derivative database of OpenStreetMap's, offered under the
  ODbL as its section 4.4 asks: `/exports/de-openstreetmap.csv`
  (`apps/web/src/app/exports/de-openstreetmap.csv/route.ts`) serves every listed practice, read
  from the database at each request (cached a day by HTTP caches), with its OpenStreetMap type, id
  and URL, name, kind (listing slug), fields, street, postcode, town, Gemeinde key, point, phone
  and website: what the import derived from each object, never what an owner adds to a claimed
  page. The response carries a `Link: <…odbl/1-0/>; rel="license"` header, and the data page
  (`/de/daten#openstreetmap`) states the licence and links the file.
- **Back to the source.** Each practice's page links its object
  (`https://www.openstreetmap.org/node/123`) and its editor (`…/edit?node=123`, "Auf
  OpenStreetMap bearbeiten"): an error is corrected in OpenStreetMap, and the next monthly run
  carries it.
- **Kinds** (`deOsmPracticeKind`, profession codes in `packages/core/src/taxonomy/de.ts`): a
  dentist's (`amenity`/`healthcare=dentist`, `zahnarztpraxen`), a physiotherapist's
  (`physiotherapiepraxen`), a psychotherapist's (`healthcare=psychotherapist`,
  `psychotherapeutische-praxen`); a doctor's is filed by its `healthcare:speciality` (the tag's
  values, and the German and misspelt ones mappers write: `allgemeinmedizin`, `innere_medizin`,
  `gynecology`): `general` → `hausarztpraxen` whenever it is one of the fields, psychiatry and
  neurology → `arztpraxen` (a psychiatrist is no psychotherapist's practice), else the first field
  that has a kind: `paediatrics` → `kinderarztpraxen`, `gynaecology`/`obstetrics` →
  `frauenarztpraxen`, `ophthalmology` → `augenarztpraxen`, `otolaryngology` → `hno-praxen`,
  `dermatology` → `hautarztpraxen`, `orthopaedics`/`trauma` → `orthopaedische-praxen`,
  `internal`, `cardiology`, `gastroenterology` and the other fields of internal medicine →
  `internistische-praxen`, `urology` → `urologische-praxen`, `psychotherapy` →
  `psychotherapeutische-praxen`, `dentistry`, `orthodontics`, `oral_surgery` → `zahnarztpraxen`;
  without a known field, what its name says (`Hausarztpraxis`, `Praxis für Frauenheilkunde`,
  `HNO-Praxis`, `Dr. med. dent.`); else `arztpraxen`. Each field is printed on the page
  (`fachrichtung`, the Weiterbildungsordnung's names: "Frauenheilkunde und Geburtshilfe").
- **Names.** As mapped, a partnership's or company's legal form at the end dropped (`GbR`,
  `PartG mbB`, `GmbH`). A person's name stays the practice's name ("Dr. med. Erika
  Probefrau"): no person record, no first name, no identifier is made of it.
- **Left out, and counted** (`stats.sources.osm.skipped`): objects without a name; what is no
  practice (a hospital's or a laboratory's tags beside the doctor's, `healthcare=alternative`,
  `optometrist`, `midwife`, a vet's, an alternative practitioner's or an emergency department's
  name); a building of practices (`Ärztehaus`, `Ärztezentrum`, `Gesundheitszentrum`); a disused
  practice; a practice mapped twice (its node and its building, one name at one address: the
  node's). A practice the registers already list, at the same postcode under the same name (a
  hospital's psychiatric outpatient clinic or day clinic, a private clinic, mapped as a doctor's
  practice), is not staged (`osmDuplicates`, `stats.staged.osmDuplicates`): one place of care,
  one page, the register's. The same name is the same words but the town's, one name the start
  of the other, or at least two words in common making three quarters of the shorter name and
  half of the longer (`sameFacilityName`); a medical care centre (MVZ), a practice, or a practice
  "am Klinikum" or "im Krankenhaus" is never a register's facility, whatever it shares with one.
  On the extract of 4 December 2026, 24 practices were left out so (private and day clinics,
  psychiatric outpatient clinics), and a couple of practices on a hospital's grounds that share
  two words with it (`Kardiologie Zentrum München Bogenhausen`).
- **Never read**: e-mail addresses, opening hours, operators, descriptions and notes. A phone
  number of practices at more than three addresses is a call centre's and is not stored.
- **Keys.** `DE-OSM`, the object's type letter and id (`n123456`, `w42`, `r7`), in the URL after
  `osm` (`/de/einrichtung/dr-med-erika-probefrau-osmn9000000001`). A practice re-mapped as another
  object gets a new page and the old one is removed after two runs without it
  (`DE_MISSING_RUNS.osm`).
- **Places.** A practice is at its mapped point (`geo_precision = 'address'`), so the postcode
  search (#366) lists it by distance. Its Gemeinde is the one its `addr:city` names (the homonym
  nearest its point), Berlin's and Hamburg's by their key; a practice mapped without its town, or
  with a town no Gemeinde is named (a district, a village), is placed by its neighbours
  (`NeighbourIndex`: the Gemeinde most of the five nearest facilities placed for sure within
  1.5 km lie in), else by its postcode's Gemeinde as the run's facilities place it, else at the
  Gemeinde whose centre is nearest within 15 km. Germany publishes no open boundaries of its
  Gemeinden: a practice in a city's outskirts is told from one across the boundary by its
  neighbours, which the nearest centre cannot do. A practice without its town prints its
  Gemeinde's name.
- **Guards.** The floors of `osm` (100 lines, 80 practices) only catch an empty extract; every
  Land must answer, and the 10% change in practices or 30% in bytes since the last successful run
  is approvable. Mappers add about 1% a month.
- **Coverage.** OpenStreetMap is not complete: the search, the data page and the legal pages
  say so ("Arztpraxen aus OpenStreetMap, noch nicht vollständig"). The practices are national:
  they are filed under no Land (`DE_LIST_STATES`), and a search for a kind in a Kreis without it
  reads its gap from the listing pages.
- **Schedule.** The extract differs at every download (mappers edit every day), so the monthly
  run never ends as unchanged; an approval of a blocked run reads the kept files
  (`approve.sameFiles`).

Measured on 4 December 2026, as `apercura_etl`, on a database where main's code (bb714ad3) had
imported Germany from the live lists (8,834 pages), then `etl:de --dry-run` with this source
against the live Overpass API:

|            |                                                                                                                                                                                                                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Extract    | 72,094 objects, 19.5 MB; 68,361 practices read; left out: 2,542 without a name, 640 buildings of practices, 237 by their name, 153 alternative practitioners, 81 mapped twice, 20 opticians, 21 laboratories, 13 midwives, 10 hospitals, 8 vets and a few more; 75 shared numbers    |
| Kinds      | dentists' 17,109 · doctors' (other or unknown field) 11,452 · GPs' 10,749 · physiotherapists' 10,586 · psychotherapists' 4,214 · internists' 3,210 · gynaecologists' 2,327 · eye 1,851 · paediatric 1,841 · orthopaedic 1,716 · ENT 1,328 · dermatology 1,137 · urology 817 (68,337) |
| Duplicates | 24 practices the registers already list, not staged                                                                                                                                                                                                                                  |
| Places     | 68,334 of 68,337 in their Gemeinde: by town name 37,536, by neighbours 21,284, nearest centre 5,983, by key (Berlin, Hamburg) 2,952, postcode 579; 3 unplaced (unpublished)                                                                                                          |
| Phones     | 39,250 practices with a phone; 31,102 with a website                                                                                                                                                                                                                                 |
| Pages      | +68,337 pages (68,334 indexable), 2 of 8,834 changed (the lists' own changes since the import), 0 unpublished; +23,574 listing pages (10,042 indexable listings in all); no breaker trips                                                                                            |
| Duration   | 41 minutes: the extract 40 (the public server answered 502 "at capacity" to about one query in two, each retried), the merge 54 s; peak RSS 0.37 GB (0.78 GB for the whole process, `time -l`)                                                                                       |

### Identifiers

Neither the directory nor Brandenburg's list publishes a stable id: the
directory's `KH_ID` is a pseudonym drawn anew for every edition ("zufällig
generierte"), and Brandenburg's feature ids are row numbers. One scheme per
source, so a source left out keeps its rows (`DE_ID_SCHEMES` in
`packages/core/src/slugs.ts`), whose letters name it in the URL:

| Scheme                                             | Key                                                                                                               | URL                                                              |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `DE-KHV`                                           | derived: ten hex digits of the SHA-256 of the municipality key, street, house number, hospital name and site name | `/de/einrichtung/klinikum-beispiel-erfurt-k40b2300bae`           |
| `DE-RHV`                                           | derived the same way from the clinic's name                                                                       | `/de/einrichtung/rehaklinik-fiktivia-r161d4b92c2`                |
| `DE-APO-TH`                                        | the number of the pharmacy's file at the Landesamt (`Az_VIS` `5040-24-2484/420` → `420`)                          | `/de/einrichtung/beispiel-apotheke-th9001`                       |
| `DE-APO-BB`                                        | derived from the postcode, street, house number and name                                                          | `/de/einrichtung/fiktiv-apotheke-am-park-bbef2771a4ae`           |
| `DE-APO-BE`                                        | derived from the postcode, street, house number and name                                                          | `/de/einrichtung/fiktiv-apotheke-am-gendarmenmarkt-bec86a5edf38` |
| `DE-PFL-NW`                                        | derived from the postcode and the street with its number (one page per address)                                   | `/de/einrichtung/seniorenzentrum-beispielhof-pnw393d4613cb`      |
| `DE-PFL-BE`, `DE-HOS-BE`                           | the facility's Institutionskennzeichen (IK), nine digits                                                          | `/de/einrichtung/hospiz-musterhaus-hbe469990001`                 |
| `DE-PFL-BB`, `DE-PFL-HH`, `DE-PFL-TH`, `DE-HOS-TH` | derived from the postcode, street (and number) and name                                                           | `/de/einrichtung/pflegeheim-probehaus-pbb83ef216811`             |
| `DE-OSM`                                           | the OpenStreetMap object: its type's letter (`n`, `w`, `r`) and its id (#376)                                     | `/de/einrichtung/dr-med-erika-probefrau-osmn9000000001`          |

A derived key compares its parts without case, accents, spaces or punctuation and
reads `Str.` as `Straße` (`deSiteKey`, `src/sources/de/names.ts`), so an edition
that adds a dash keeps the page; a renamed hospital or a moved site gets a new
page and the old one is removed. Each facility has one site, keyed by the same
key (`source` per source: `de-destatis-khv`, `de-destatis-rhv`, `de-apo-th`,
`de-apo-bb`), and one activity `{key}@{key}`.

### Minimisation and what is left out

- Read from the directory: the Land, Kreis and Gemeinde codes, name, site name,
  street, house number, postcode, town, phone, operator type, kind of facility,
  emergency care level and modules, and which departments have beds. **Never
  read into a row, so never stored**: e-mail and web addresses, the operator's
  name, the beds and the pseudonymous id (used only to count a hospital's sites
  while parsing).
- A phone is stored as a facility's only when at most three hospitals or clinics
  of its sheet publish it (`MAX_PHONE_OWNERS`): the sites of one hospital share
  its switchboard, which stays; a number of several facilities is an operator's
  (`stats.sources.<source>.counters.sharedPhones`: 4 clinics in 2024).
- Names: the legal form at the end is dropped (`gGmbH`, `SE & Co. KG`, `e. V.`…),
  and so are the directory's site labels (`Hauptstandort`, `Stationäre
Behandlung`); a hospital with several sites prints `{hospital} – {site}` when
  the site's name adds something (`hospitalSiteName`). Nothing is re-cased.
- Kinds (`deHospitalKind`, `packages/core/src/taxonomy/de.ts`): a hospital site
  whose every department is psychiatric or psychosomatic (`29xx`, `30xx`, `31xx`)
  lists with the psychiatric hospitals, one whose every department is a
  children's one (`10xx`–`13xx`, `3610`) with the children's hospitals; one whose
  departments are psychiatric beside neurology (`28xx`: Asklepios Fachklinikum
  Teupitz) with the psychiatric hospitals, one its name calls a children's
  hospital, with a children's department and none for adults (`01xx`–`09xx`,
  `15xx`, `24xx`, `25xx`, `29xx`: AKK Altonaer Kinderkrankenhaus) with the
  children's hospitals (#357); any other
  with the hospitals; a site without departments with beds (day clinics,
  outpatient clinics: 596 in 2024) by its names. `0000` (no department) and
  `3700` (other) never decide and are not shown.
- Qualifications (`source`): `fachabteilung` (code and name of each department,
  without the day-clinic remark), `notfallstufe` (Basis-, Erweiterte, Umfassende
  Notfallversorgung, § 136c SGB V), `notfallmodul` (Schwerverletzte, Kinder,
  Spezial, Schlaganfall, Herz), `traeger` (public, non-profit, private),
  `einrichtungstyp` (Hochschulklinik, Plankrankenhaus…), and for Thuringia
  `apotheke` (main pharmacy or branch) and `barrierefreiheit` (step-free, or with
  restrictions as published).
- Brandenburg's list holds the pharmacies of hospitals under their hospital's
  name (13 in October 2026): they serve wards, not the public, and are left out
  (`skipped["hospital pharmacy"]`). Thuringia's location note completes a name
  only when it says where (`am Markt`).
- GDPR objections: the rows of a suppressed key are dropped while parsing
  (`stats.suppressedLines`), and the purge of #116/#118 runs in the merge, as in
  the other markets.

### Places and precision

Places (`directory.places`, `country = 'DE'`), from GV-ISys, imported once:

- **regions**: the 16 Länder (`09`); no listing pages, slugged after the Kreise
  (`berlin` is the Kreis, `berlin-11` the Land);
- **departments**: the 400 Kreise and kreisfreie Städte (`09162`), named the way
  people say them (`München` the city, `Landkreis München`, `Kreis
Dithmarschen`, `Rhein-Sieg-Kreis`, `Region Hannover`);
- **communes**: the 10,751 Gemeinden (`09162000`), slugged unique within their
  Kreis; the 202 uninhabited areas outside any Gemeinde (forests, lakes, coastal
  waters) are left out. A kreisfreie Stadt is a Kreis and a Gemeinde at once (its
  Gemeinde part is `000`): like Paris, its city page is its Kreis's.

A site is placed (`placeFacility`, `src/sources/de/places.ts`) in the Gemeinde of
its municipality key; Berlin's and Hamburg's rows carry a district's
statistical code and are read as their city (`11000000`, `02000000`). Else by
its town's name in its Land (the variants of a two-part or bracketed name:
`Cottbus/Chóśebuz`, `Am Mellensee (OT Sperenberg)`), the homonym nearest its
point when it has one; else, for a site without a point, when one Gemeinde in
Germany bears the name, that one (two 2024 sites are filed under the Land of
their hospital's seat: Mainz's university hospital's site in Wiesbaden); else
the Gemeinde whose centre is nearest its point in its Land, within 15 km; else
its Kreis. A facility with a point is never placed in another Land by its name
(#287): Brandenburg's list shortens 14621 Schönwalde-Glien to "Schönwalde",
the name of a single Gemeinde in Vorpommern, and its point places it in
Havelland. A name in its own Land still wins over a point far from it: a list's
point can be wrong (Schulzendorf's Apotheke am Rathaus is pinned in Brandenburg
an der Havel), its town seldom is.

The directory publishes **no coordinates**: a hospital or clinic is located at
its Gemeinde's geographic centre (GV-ISys's `Mittelpunktkoordinaten`):
`geo_precision = 'city'`, `geo_source = 'centroid'`, never a map pin, distances
approximate. Pharmacies are at their published point (`'address'`, `'source'`;
Thuringia's converted from UTM 32N, `src/lib/utm.ts`), and so are the care homes
and hospices but Brandenburg's, whose list has no coordinates: they sit at their
Gemeinde's centre, like the hospitals. Postcode areas are not open, so a postcode
places a site only when nothing else does and it has no point (#327: 44 of
Brandenburg's care homes in December 2026, whose towns are written "Bernau" for
Bernau bei Berlin, "Frankfurt (Oder)" with a postcode of several Gemeinden'
seats, "Prieschka" for a district): among the Gemeinden its town names or begins
or ends (`Blankenfelde-Mahlow` for "Mahlow"), the one whose seat has the postcode
(GV-ISys), else the one the run's other facilities with that postcode lie in,
placed by their key or by their name and point; never the Gemeinde nearest a
point, which can lie across a Kreis border. Three homes in districts no Gemeinde
and no other facility names stay unplaced, and unpublished. No geocoder is called.

### Guards

Per source (`checkDeSource`): quarantine within 1%; floors of lines and
facilities (`khv` 200 and 150, `rhv` 100 and 80, each pharmacy list 50 and 40;
the care lists from `pfl-nw` 100 and 80 to `hos-be` 5 and 5, `DE_LIMITS`; never
approvable); the directory's edition never older than the last imported
(never approvable); at most 10% more or fewer facilities and 30% more or fewer
bytes than the last successful run that read it (approvable: a new edition
changes more than a month does). A source that cannot be fetched, read or pass
its floors is left out and keeps its facilities (they are not counted missing);
the run imports the others and exits `3`. After staging (`checkDePlaces`): 99%
of the sites in their Gemeinde and 98% located (approvable). Then the breakers on
Germany's own pages, as everywhere.

**Absences** (`DE_MISSING_RUNS`): a run reads a new edition of the directory
once a year, so a hospital site or clinic missing from it is removed at once;
a pharmacy, care home or hospice missing from its list twice in a row. A claimed page is kept and
counted for review.

### Schedule and monitoring

The scheduler runs `etl:de $ETL_DE_SCHEDULE_ARGS` on the 2nd of every month at
22:30 UTC (`docker/crontab`), when no weekly import runs; unchanged files end the
run after their download (3 MB). Alert on exit codes 1, 2 and 3. The directory
changes once a year: alert when the edition read (`stats.sources.khv.edition`)
is more than two years behind the current year, and on the age of the last
pharmacy change only if a list stops answering (exit 3).

```sql
-- Germany's last runs: status, edition, per-source counters, placement and totals.
SELECT id, status, finished_at, stats -> 'sourceErrors' AS errors,
	stats -> 'sources' -> 'khv' -> 'edition' AS edition, stats -> 'staged' AS staged,
	stats -> 'totals' AS totals
FROM directory.etl_runs WHERE source = 'de' ORDER BY id DESC LIMIT 5;
```

### Measured run (files of 26 November 2026)

Laptop, local PostGIS 17, fresh database, the real files (downloaded once into a
scratch directory, the run quoted in the pull request):

|           |                                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Duration  | places 5 s (download included); dry run 5 s (download 1.9 s, read models 1.3 s), peak RSS 0.16 GB                                          |
| Lines     | khv 2,758 (2,758 imported), rhv 1,066 (1,065: one duplicate), apo-th 472 (471: one without a file number), apo-bb 531 (518: 13 hospitals') |
| Kinds     | hospitals 2,095 · psychiatric hospitals 634 · children's hospitals 29 · rehabilitation clinics 1,065 · pharmacies 989 (4,812)              |
| Phones    | 4,242 sites with a number; 4 shared numbers left out (clinics); 5 of Brandenburg's numbers unreadable                                      |
| Sites     | 4,812, all in their Gemeinde (4,288 by key, 510 by town, 14 by point); 3,823 at their Gemeinde's centre, 989 at their address              |
| Indexable | 4,812 facility pages; 936 indexable listing pages of 3,489                                                                                 |
| Places    | 16 Länder, 400 Kreise, 10,751 Gemeinden (GV-ISys, 31 December 2025)                                                                        |

### Local development

```sh
bun run etl:places --country de --source-dir packages/etl/fixtures/de   # synthetic places
bun run etl:de --source-dir packages/etl/fixtures/de --offline          # synthetic data
bun run --cwd packages/etl fixtures:de                                  # regenerate the fixtures
```

`packages/etl/fixtures/de` holds **synthetic** files in the sources' exact
formats (`krankenhausverzeichnis.xlsx` with its stray-space ` KHV_2024` sheet and
record descriptions, `apotheke_th.zip` in UTM 32N, `apotheken_bb.json`, and the
care lists and Berlin's pharmacies of #327: `heime_nw.json`, `pflegeheime_be.json`,
`hospize_be.json`, `pflegefonds_bb.csv`, `pflegeheime_hh.json`, `altenheime_th.zip`,
`hospiz_th.zip`, `apotheken_be.json`, written by `generate-de-care.ts`) and a
municipalities' directory of ten Länder, thirteen Kreise and fourteen Gemeinden
with their real keys, populations and centres (`gemeindeverzeichnis.xlsx`),
generated deterministically by `packages/etl/fixtures/generate-de.ts`: made-up
hospitals, clinics and pharmacies, two sites of one university hospital filed
under Berlin's districts, a children's hospital under one of Hamburg's, two
hospitals at one address in München, a site filed under the wrong Land, a
psychiatric day clinic without departments, a chain of clinics sharing a number,
a hospital's pharmacy, made-up e-mails, web addresses and operators (to check
they are never stored), and filler rows above the floors. Never commit real
rows. `test/de-integration.test.ts` imports them next to the French and Spanish
fixtures: the other markets untouched both ways, names, kinds, qualifications
and nothing unneeded stored, placement (key, Berlin's districts, town name,
district names), read models without Land listings, idempotence, a dry run, an
older edition refused, an unreadable list left out, absences (at once for the
directory, after two runs for a list), objections, the breaker and `--approve`.

## Switzerland

`etl:ch` builds Switzerland's directory (`/ch` in German, `/ch-fr` in French,
`/ch-it` in Italian) from the Federal Office of Public Health's hospital
figures and the cantons' open lists (issue #154,
[ADR 0002](./adr/0002-multi-country.md#switzerland-ch)). Everything above about
roles, ownership, the outbox and `--approve` applies, and the per-list
behaviour is Austria's and Italy's; this section says what differs.

```sh
bun run etl:places --country ch          # once (etl:ch does it on its first run), then each January
bun run etl:ch                           # monthly
bun run etl:ch --sources zh-heime,ge-ems # some lists only
bun run etl:ch --dry-run                 # everything, then roll back
bun run etl:ch --approve=<run_id>        # accept what a blocked run reported
```

A Swiss page is a **facility, never a person**: a hospital or clinic site, a
nursing home, a pharmacy. No health professional is listed: MedReg, PsyReg and
GesReg may be consulted one by one but their bulk data needs an agreement with
the FOPH, Refdata's GLN partner data is not open, and no list naming people is
read ([`docs/data-requests/ch.md`](./data-requests/ch.md)). What a list says of
a person (Basel-Landschaft's responsible pharmacist, an e-mail address that
names its owner, a care-of person in a hospital's name) is never read into a
row.

What each canton's lists hold once imported. The pages never print this table
as fixed text: the home, the listings, the search and the data page name, for
each kind, the cantons whose list has at least one published facility (see
[Coverage on the pages](#coverage-on-the-pages)), so a list that is left out,
turned off or never imported is never claimed:

| Kind of facility                  | Where                                                                                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hospitals, clinics, birth centres | Every canton (the FOPH's figures, every hospital and clinic and their sites); Bern, Geneva, Basel-Stadt and Jura add their own lists' points, phones and a few units            |
| Nursing homes                     | Zürich (the canton's list, and the city's for its own homes), Bern, Geneva, Basel-Stadt, Basel-Landschaft and Jura (a few homes just across their borders, on their lists, too) |
| Pharmacies                        | Basel-Landschaft (every pharmacy with an operating licence) and Geneva (only the pharmacies that vaccinate: no open list of all of them)                                        |

### Sources

Verified on 27 November 2026 on opendata.swiss (`rights` of each distribution)
and on each publisher's own terms. Only "Open use" (`terms_open`) and "Open
use. Must provide the source." (`terms_by`) lists are read; a list whose terms
ask for permission before commercial use is not read without permission. The FOPH's
2024 figures and later editions have written permission to be reused with attribution
(4 December 2026; [request and grant](data-requests/ch.md#how-to-ask)). Every
credit is printed on the pages built from the list and on the data sources page
(`/ch/daten`, `/ch-fr/donnees`, `/ch-it/dati`), in the publisher's own words and
languages, and kept in `switzerland.registries`
(`packages/core/src/country/ch.ts`).

| List (`--sources`)                           | Distribution                                                                                                                                                                                                                                   | Terms and credit                                                                                                                        | Format, rows (27 November 2026)                                                                                                                                                                                              |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FOPH hospital figures 2024 (`bag`)           | `kzp24_data.xlsx` of [Kennzahlen der Schweizer Spitäler 2024](https://opendata.swiss/de/dataset/kennzahlen-der-schweizer-spitaler-2024), from `spitalstatistik-ld.bagapps.ch` (the distribution's `opendata.bagnet.ch` answered 503 for a day) | FOPH written permission of 4 December 2026, credit "Quelle: © Bundesamt für Gesundheit (BAG), …"                                        | XLSX, sheets `KZ2024_KZP24` (270 hospitals) and `Standorte_KZ2024_KZP24` (596 sites, 8 administrative sites not read); yearly, the edition is fixed in `CH_HOSPITAL_FIGURES_YEAR`                                            |
| Bern hospitals (`be-spitaeler`)              | the canton's web feature service, layer `SPITAL_SPITKLIN_VW_8200`, GeoJSON                                                                                                                                                                     | `terms_open`; the canton's terms: "Freie Nutzung. Quellenangabe ist Pflicht"; "Spitäler und Kliniken © Gesundheitsamt des Kantons Bern" | 72 sites, WGS 84 points, four flags (acute, psychiatry, rehabilitation, birth)                                                                                                                                               |
| Bern homes (`be-heime`)                      | the same service, layer `ILV_STOALTER_VW_20214`                                                                                                                                                                                                | `terms_open`, the same terms; "… © Amt für Integration und Soziales des Kantons Bern"                                                   | 269 homes, phone, operator (e-mail not read)                                                                                                                                                                                 |
| Geneva hospitals (`ge-hopitaux`)             | SITG `DAS_HOPITAUX_CLINIQUES-geojson.zip`                                                                                                                                                                                                      | `terms_open`; SITG's conditions, level A (free access): « Source : Portail des données SITG (État de Genève), téléchargé en date du … » | 40 entries, 23 read (hospitals and clinics; the HUG's outpatient consultations are departments)                                                                                                                              |
| Geneva nursing homes (`ge-ems`)              | SITG `DAS_EMS-geojson.zip`                                                                                                                                                                                                                     | as above                                                                                                                                | 54 EMS, keyed by the cantonal address id `IDPADR`                                                                                                                                                                            |
| Geneva pharmacies (`ge-pharmacies`)          | SITG's service `GEO_SANTE_VACCINATION_PHARM`, GeoJSON                                                                                                                                                                                          | as above                                                                                                                                | 132 pharmacies that vaccinate                                                                                                                                                                                                |
| Basel-Landschaft pharmacies (`bl-apotheken`) | data.bl.ch dataset 10320, GeoJSON export                                                                                                                                                                                                       | `terms_by`; "Quelle: Kanton Basel-Landschaft, Amt für Gesundheit (data.bl.ch)"                                                          | 48 pharmacies, keyed by the business's GLN; the responsible pharmacist's names are not read                                                                                                                                  |
| Basel-Landschaft homes (`bl-heime`)          | data.bl.ch dataset 10310                                                                                                                                                                                                                       | as above                                                                                                                                | 33 homes with their commune number (some in Basel-Stadt)                                                                                                                                                                     |
| Basel-Stadt hospitals (`bs-spitaeler`)       | `api.geo.bs.ch/stac/v1/download/SPTL/latest/geojson` (a ZIP)                                                                                                                                                                                   | `terms_by` (CC BY 4.0); "Quelle: Kanton Basel-Stadt (geo.bs.ch), CC BY 4.0"                                                             | 13 hospitals with category and emergency department                                                                                                                                                                          |
| Basel-Stadt homes (`bs-heime`)               | `…/APFH/latest/geojson`                                                                                                                                                                                                                        | as above                                                                                                                                | 50 entries, 43 read (day centres left out)                                                                                                                                                                                   |
| Zürich homes (`zh-heime`)                    | `KTZH_00003102_00006486.csv` of [Alters- und Pflegeheime Kanton Zürich](https://opendata.swiss/de/dataset/alters-und-pflegeheime-kanton-zurich)                                                                                                | `terms_open`; "Quelle: Kanton Zürich, Gesundheitsdirektion, …"                                                                          | yearly figures in long format (32,781 lines, 2019–2025): the homes of the latest year (212), keyed by their id                                                                                                               |
| Zürich city homes (`zh-stadt-heime`)         | the city's web feature service `ogd.stadt-zuerich.ch/wfs/geoportal/Gesundheitszentrum`, layer `poi_gesundheitszentrum_view`, GeoJSON ([Gesundheitszentren](https://data.stadt-zuerich.ch/dataset/geo_gesundheitszentrum))                      | CC0 1.0 (`terms_open`); "Quelle: Stadt Zürich, Gesundheitszentren für das Alter (data.stadt-zuerich.ch)"                                | 50 entries (1 December 2026), 37 read: the department's care centres and nursing flats, WGS 84 points and phones; its administration, training and other departments' entries left out, as are managers and e-mail addresses |
| Jura institutions (`ju-institutions`)        | `SSA_19_04_Institutions_de_soins_et_de_sante.zip` (geo.jura.ch)                                                                                                                                                                                | `terms_by`, level A; « © Géodonnées de la République et Canton du Jura »                                                                | a shapefile (Windows-1252, LV95 multipoints), 35 entries, 18 read (hospitals, EMS, medicalised homes, birth centre)                                                                                                          |
| Places                                       | the BFS commune register's API (`agvchapp.bfs.admin.ch/api/communes/snapshot?date=…`) and swisstopo's postcode directory (`ortschaftenverzeichnis_plz_4326.csv.zip`)                                                                           | `terms_open`; "Quelle: BFS – Amtliches Gemeindeverzeichnis der Schweiz", "© swisstopo"                                                  | 26 cantons, 144 districts (9 stand-ins), 2,110 communes; 5,717 locality parts                                                                                                                                                |

`ETL_CH_<ID>_URL` (`ETL_CH_BAG_URL`, `ETL_CH_ZH_HEIME_URL`…) overrides a list's
address, `ETL_CH_POSTCODES_URL` and `ETL_CH_COMMUNES_URL` the places'. Bern's
layer names are numbered by its server and may change: a list that cannot be
fetched is left out, and the run says so.

### Turning a list off

`--sources` (or `ETL_CH_SOURCES`, which `--sources` overrides) names the lists a
run imports (`bag,zh-heime`), or every list but some, each prefixed with a
minus (`-ge-hopitaux,-ge-ems,-ge-pharmacies`). The two forms never mix, an
unknown id is an error, and at least one list must be left.

A list that is not selected is not "left out": it is not fetched, it never
appears in `stats.sourceErrors`, and the run exits 0. `etl_runs.scope.sources`
records the selection. Its rows are not touched either: its facilities are
neither counted missing nor removed, its activities and sites stay, and their
pages stay as the last run that read the list left them (so the pages keep
naming its canton while they are published). Only a run that reads the list
again and no longer finds a facility removes it, after two runs as everywhere.
A run with the same selection on unchanged files is skipped; changing the
selection always runs.

#### FOPH hospital edition transition (#389)

The import reads the 2024 edition and the archived 2023 workbook (identity reference
only). The FOPH has no durable site identifier in these sheets, and many operator
and site names change between editions. A conservative reciprocal matcher first
keeps identical keys, then reconciles unique sites with corroborating names,
addresses or the same operator; ambiguous sites stay separate. The canonical 2023
key is retained so existing page identities, claims, closures and suppressions
continue to apply. If the reference cannot be read, BAG is left out; the other
lists may still run. A later edition must review the identity transition against
all previously published editions, including new sites from 2024.

On a real baseline of 1,246 indexable Swiss facilities (the production home
count), a restricted-role dry run of the 2024 edition preserved 109 of 120 changed
keys. It would modify 297 pages (23.84%), insert 12 and unpublish 10 (0.80%).
The modified guard alone blocked. Release task `389-ch-reimport` has a 48%
modified bound and does not raise the unpublished bound. Basel-Stadt can serve
differently ordered CSVs on repeat requests, so the task approves the identical
downloaded files (`sameFiles`). Its result remains
visible on `/api/status/imports`. Public attribution, edition dates and coverage
copy use the latest successful BAG run, not the configured next edition.

#### Geneva's lists from the production server

Geneva's SITG servers (`extract.sitg.ge.ch`, `vector.sitg.ge.ch`) answer HTTP
406, with a page saying the visitor probably uses a VPN, to requests from some
datacenter addresses, the production server's among them. `ge-hopitaux`,
`ge-ems` and `ge-pharmacies` are then left out of every run (`stats.sourceErrors`,
exit code 3), and production publishes no Geneva nursing home or pharmacy.
Geneva's hospitals and clinics still come from the FOPH's figures, without the
points and phones the canton's list adds, and the pages say so on their own:
they stop naming Geneva for the kinds it no longer has.

The block is by address, not by request: on 1 December 2026 the three
addresses answered 200 to the import's own headers and user agent from a
residential connection, while production's requests get the 406 page. The
import does not work around the block. Until SITG allows the server, turn
the three lists off so the monthly run exits 0 and an exit code 3 means a new
problem again:

```sh
# The Docker stack's scheduler (docker/compose.app.yml passes it this variable only):
ETL_CH_SCHEDULE_ARGS="--sources -ge-hopitaux,-ge-ems,-ge-pharmacies"
# Any other run of etl:ch (a host's cron, a run by hand) reads its environment:
ETL_CH_SOURCES=-ge-hopitaux,-ge-ems,-ge-pharmacies
```

The fix is to ask SITG to allow the server
([`data-requests/ch.md`](./data-requests/ch.md#genevas-lists-blocked-from-the-server)),
then drop the setting: the next run reads Geneva's lists again and the pages
name Geneva for every kind its lists give.

### Coverage on the pages

The cantons a Swiss page names come from the directory, never from the
catalogs: `getSwissCoverage` (`apps/web/src/server/queries/swiss-coverage.ts`)
reads the registries of the published Swiss facilities (active, not withheld,
with a page), from their current activities' sources and their `quelle`
credits, and maps each cantonal registry to its canton (`CH_LIST_CANTONS` in
`packages/core/src/country/ch.ts`, checked against `CH_SOURCES`). A canton is
named for nursing homes or pharmacies when its list has one published facility
of that kind, and for hospitals when its hospital list gives a page or is
credited on a FOPH site; the FOPH's figures stand for every canton. The texts
(`SwissCoverage` in the catalogs) give each canton's name in the page's
language and join them as the language joins a list, with the cases of one
canton and of none. The query is cached for days and tagged like the home's
figures (`registry`, `sitemap`, `practitioner:*`): the import sends `sitemap`
with any change, so the first visitor after a run that adds or drops a list
reads the new coverage.

The search's message for a place whose canton has no list of the kind ("not
covered yet") names the covered cantons the same way: the cantons of the
registries of the kind's published facilities (`listAreas`,
`apps/web/src/lib/regional-gap.ts`), never the cantons those facilities lie in,
since a list holds a few homes across its border (Bern's two in Solothurn). So
does Germany's for pharmacies, by Land (`DE_LIST_STATES`): a misplaced pharmacy
once made it claim Mecklenburg-Vorpommern (#287).

### Identifiers and deduplication

One scheme per list (`CH-BAG`, `CH-BE-SPITAL`, `CH-BE-PH`, `CH-GE-HOP`,
`CH-GE-EMS`, `CH-GE-PHARM`, `CH-BL-PHARM`, `CH-BL-PH`, `CH-BS-SPITAL`,
`CH-BS-PH`, `CH-ZH-PH`, `CH-ZH-GFA`, `CH-JU`), and the URL names it
(`/ch/einrichtung/stadtspital-musterberg-nord-h367757611`). The FOPH's figures
number nothing, and Bern's, Geneva's hospitals', Basel-Stadt's and Jura's ids
look renumbered at each export (1 to n), and Zürich city's list has no number of its own: their key is derived from the canton, the name, the
street and the postcode (FNV-1a, nine digits, as Salzburg's in Austria), so a
renamed or moved facility gets a new page and the old one goes after two
runs. Stable numbers are used where a list has them: a Basel-Landschaft
pharmacy's GLN, a Geneva home's `IDPADR`, a Zürich home's id.

A site the figures name by its town alone ("Payerne", "Standort Wil") is printed
with its hospital's name ("Hôpital Intercantonal de la Broye (HIB) – Payerne");
its key stays the figures' site name.

Lists overlap. A canton's hospital that is a site of the FOPH's figures is that
site's page (same commune or postcode, and the same name and street, the same
name, or the same street and kind; two different streets are two facilities):
the canton adds its point, phone and emergency department and is credited on
the page (`quelle`). On the real lists: 64 of Bern's 72 entries, 9 of Geneva's
23, 10 of Basel-Stadt's 13, 5 of Jura's hospitals. Without the FOPH's figures
in a run, the cantons' hospitals are not read and keep their pages, so none
doubles a FOPH site. A home two cantons list (Basel-Landschaft lists some of
Basel-Stadt's) is one page, its own canton's (3 homes).

The canton of Zürich's list counts the city's own homes (the Gesundheitszentren
für das Alter and their nursing flats) as one business, "Gesundheitszentren
für das Alter der Stadt Zürich", at its administration's address (#287). When
the city's list is read and gives homes, that entry is left out and its page is
removed in the same run (`stats.replaced`, `stats.closed`); the city's 37 homes
have pages of their own. With the city's list turned off or unreadable, the
canton's entry stays.

A facility known closed (`src/sources/ch/closures.ts`,
[Closures](#closures)) has no page, and neither has its twin on a canton's list.

### Places and precision

A canton is a region (`ZH`), a district a department (its BFS number), a
commune a commune (its BFS number); names are the BFS's official ones in every
language of the market ("Genève", "Bern / Berne"; a canton's slug is its first
name: `bern`, `valais`). Listings exist per canton too (migration
`0029_ch_market`); the nine stand-in districts of the cantons without districts
("Kanton Zug", "Canton de Genève") have listings that answer but are never
indexed, since they repeat the canton's.

A facility is placed with swisstopo's postcode directory: by the commune
number its list gives (Basel-Landschaft's homes), else its postcode and
locality (for a canton's list, the postcode's part in that canton first: 4052
and 4053 Basel reach into Münchenstein and Binningen, 3365 Grasswil into Aeschi
SO, and Bern's homes there are Bern's, #287; not the FOPH's figures, whose
canton is that of 2023 and files Moutier's hospital, in Jura since 2026, under
Bern), else the locality in its canton (a post-office box's postcode,
`3000 Bern 60`), else its point (Geneva's hospitals give no postcode), else a
neighbouring postcode (`8058 Zürich-Flughafen`). It is located at its list's
coordinates (`address` precision, a map pin: Bern, Geneva, Basel-Landschaft,
Basel-Stadt, Zürich and Jura give them, Jura in the Swiss grid, transformed
with swisstopo's approximate formulas) or at its locality's point (`city`
precision: every FOPH site the cantons' lists do not locate).

### Guards

Per list: quarantine within 2% or one line (never approvable), a floor of lines
and facilities at about a tenth of the real list (never approvable: an error
page or a truncated file), and the change since the last successful run that
read it: at most 10% or 3 facilities, 25% of bytes (approvable). Then 99% of
the sites placed in their commune, and the circuit breakers on Switzerland's
own pages as everywhere.

### Schedule and monitoring

The scheduler runs `etl:ch` on the 3rd of each month at 22:30 UTC
(`docker/crontab`), `ETL_CH_SCHEDULE_ARGS` narrows it; exit codes as for
Austria (3: imported without a list; a list turned off is not one, see
[Turning a list off](#turning-a-list-off)). The FOPH's 2023 figures do not change: a
later edition is read only once its terms allow commercial use, by changing
`CH_HOSPITAL_FIGURES_YEAR` (its sites' keys change with their names: review
the blocked run).

### Measured run (files of 26–27 November 2026)

A dry run over the real files (`--source-dir`, places imported first): 1,414
facilities, 234 hospitals, 218 psychiatric clinic sites (many of them
outpatient), 71 rehabilitation and 74 specialised clinics, 16 birth centres,
621 nursing homes and 180 pharmacies; 911 at their list's point, 503 at their
locality's; every site placed in its commune; 1,112 listing pages, 268
indexable. Per canton, nursing homes: Zürich 211, Bern 267, Geneva 54,
Basel-Stadt 40, Basel-Landschaft 34, Jura 13 (and 2 in Solothurn on Bern's
list); pharmacies: Geneva 131, Basel-Landschaft 48 (and 1 in Vaud on Geneva's
list). The whole run takes about a second.

### Local development

```sh
bun run --cwd packages/etl fixtures:ch                       # regenerate the synthetic fixtures
bun run etl:ch --source-dir packages/etl/fixtures/ch --offline
ETL_TEST_DATABASE_URL=… bun run --cwd packages/etl test     # includes test/ch-integration.test.ts
```

The fixtures (`packages/etl/fixtures/ch`) are synthetic: made-up facilities in
each list's exact format, with invented people and e-mail addresses the tests
check are never stored; the cantons, districts and communes are the real ones.

## Estonia

`etl:ee` builds Estonia's directory (`/ee`) from the Health Board's register of
healthcare providers and their activity licences and from the State Agency of
Medicines' register of pharmacies (issue #165,
[ADR 0002](./adr/0002-multi-country.md#estonia-ee)). Everything above about
roles, ownership, the outbox and `--approve` applies; this section says what
differs.

```sh
bun run etl:places --country ee   # once (etl:ee does it on its first run), then when the division changes
bun run etl:ee                    # weekly (the register is rebuilt daily)
bun run etl:ee --dry-run          # everything, then roll back
bun run etl:ee --approve=<run_id> # accept what a blocked run reported
```

An Estonian page is a **provider**: an institution holding at least one activity
licence (tegevusluba) of the Health Board, with every place where it provides
care, or a general pharmacy. The register also names the health workers
registered with each provider (28,337 rows in November 2026): they are **never
read** (ADR 0002, "Estonia": providers only, for now). Some 60 providers are sole
traders registered under their own name ("Mari Näidis"): their page prints the
name as published, under the privacy notice's article 14 information and the
objection form, as in Czechia.

### Sources

Verified on 27 November 2026 on andmed.eesti.ee (the dataset records and their
`license` field), the publishers' pages and the metadata catalogue.

| Source                                                                                                                        | Distribution                                                                                                                                                                                                                               | Licence, format, update                                                                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tervishoiuteenuse osutajate ning tegevuslubade andmestik (Terviseamet; the healthcare information system MEDRE, run by TEHIK) | `https://medre.tehik.ee/api-common/public/companies/open-data` (`od_asutused.xml`, the "Asutused" file of `https://medre.tehik.ee/open-data`); dataset `andmed.eesti.ee/datasets/tervishoiuteenuse-osutajate-ning-tegevuslubade-andmestik` | **CC BY-NC-SA 3.0** (unported, the portal's `CC_BY_NC_SA_3.0`); XML, 14.5 MB, 1,570 providers, 3,029 licences; rebuilt daily (`hetk`); field description: "Terviseameti registrite avaandmed" (updated 11.10.2023)                                        |
| Ravimiameti tegevuslubade register: apteekide koondandmed (Ravimiamet)                                                        | the export button "Apteekide koondandmed" of `https://rkav.tehik.ee/rkav/faces/pages/tegevuslubaForm/tegevuslubaOtsing.xhtml`; dataset `andmed.eesti.ee/datasets/ravimiameti-tegevuslubade-register`                                       | **CC0 1.0**; CSV (`;`, quoted, UTF-8 with a BOM), 100 KB, 495 pharmacies and branches; current on every request                                                                                                                                           |
| Aadressiandmete süsteem (ADS): aadressid ja posti sihtnumbrid (Maa- ja Ruumiamet)                                             | `https://geoportaal.maaruum.ee/docs/aadress/sihtnumbrid.zip`; metadata record `b0bd266e-b4c6-45db-b7ea-f47486b6258b`                                                                                                                       | **CC0 1.0** (the metadata record's constraint); CSV in a ZIP, 30 MB (148 MB inflated), 1,369,879 addresses in force with their postcode and point in L-EST97; rebuilt on the 5th of every month                                                           |
| Haldus- ja asustusjaotus: asustusüksused (Maa- ja Ruumiamet; the units of Statistics Estonia's EHAK classification)           | `https://s3.pilw.io/rp-kemit-kataster/EHAK/asustusyksus_shp.zip`, linked from `https://geoportaal.maaruum.ee/est/ruumiandmed/haldus-ja-asustusjaotus-p119.html`                                                                            | **open data, credited** "Haldus- ja asustusjaotus: Maa- ja Ruumiamet {date}" (the page's licence note; the Board's open data licence, `https://geoportaal.maaruum.ee/opendata-licence`); shapefile, 17 MB, 4,715 settlements; monthly; places import only |

`ETL_EE_MEDRE_URL`, `ETL_EE_APTEEGID_URL`, `ETL_EE_ADS_URL` and
`ETL_EE_PLACES_URL` override them. MEDRE's former `mveeb.sm.ee/od/*.xml` files
are gone.

**The pharmacies' export** is the register's own public search page: `etl:ee`
opens it (keeping its session cookie), reads the form that holds the button
labelled "Apteekide koondandmed" with its hidden fields and default choices, and
submits it as a browser does; the answer must be a CSV attachment. No CAPTCHA,
login or rate limit stands in the way, and nothing is guessed: a changed page
fails the source, which keeps its pharmacies (exit 3).

**Licences and attributions** (`estonia.registries`, printed on the data sources
page and the pages built from them):

- The Health Board's register: **CC BY-NC-SA 3.0**, credited "Terviseamet,
  tervishoiuteenuse osutajate ning tegevuslubade andmestik (MEDRE), CC BY-NC-SA
  3.0; Apercura on andmeid muutnud", with the licence's URL. **Non-commercial**:
  Apercura's instance is free, with no ads, no paid ranking and no paid feature,
  so its republication is not "primarily intended for or directed toward
  commercial advantage" (§ 4(c) of the licence); an operator with a commercial
  purpose must not import it ([self-hosting.md](./self-hosting.md#estonia-non-commercial-data)).
  **Share-alike**: the Estonian data as republished (pages, listings, sitemaps) is
  under CC BY-NC-SA 3.0, which the data page says; no other licence is claimed on
  it. A letter asks the Health Board to confirm this reading
  ([`data-requests/ee.md`](./data-requests/ee.md)).
- The State Agency of Medicines' register and the address data: CC0 1.0, no
  attribution required; credited anyway ("Ravimiamet, tegevuslubade register";
  "Aadressiandmed: Maa- ja Ruumiamet").
- The administrative and settlement division: credited "Haldus- ja
  asustusjaotus: Maa- ja Ruumiamet 01.11.2026" (`EE_PLACES_DATE` in
  `packages/core/src/country/ee.ts`, the `EKSPORT` date of the file the places
  came from; `etl:places --country ee` prints a warning when the file's date
  differs, and the constant is raised with the places).

**Not used**: the register's health workers (`tootajad`) and its family doctors'
lists (`od_nimistud`, which name the doctor and nurses of each list), the
pharmacists' file (`od_apteekrid`), TEHIK's MEDRE person datasets, the Health
Insurance Fund's contract partner lists and OpenStreetMap; see
[`data-requests/ee.md`](./data-requests/ee.md).

### Identifiers

The register publishes each provider's Business Register code; a page never
uses it (a sole trader's code names the person, and the page does not need it).
A provider is keyed by its **lowest-numbered activity licence in force**, the
register's immutable licence designation (`L01909`), which the Advertising Act
(§ 22(3)) has every page about a provider print anyway; licence numbers only
grow, so the key holds while that licence does. A provider whose first licence
ends is listed again under its next one, and the old page is removed after two
runs. A pharmacy is keyed by the register's place of business code
(`Tegutsemiskoha kood`). One scheme per source (`EE_ID_SCHEMES`,
`packages/core/src/slugs.ts`), whose letters name it in the URL:

| Scheme   | Key                                                      | URL                                         |
| -------- | -------------------------------------------------------- | ------------------------------------------- |
| `EE-TTL` | the five digits of the provider's first licence in force | `/ee/asutus/naidise-perearstikeskus-l00021` |
| `EE-APT` | the State Agency of Medicines' place of business code    | `/ee/asutus/naidise-apteek-ap9001`          |

Each place of activity of a provider is a site of its own (`source` `ee-medre`,
key `{licence digits}-{ten hex digits of the SHA-256 of its address}`), linked by
one activity `{licence digits}@{site key}`; a pharmacy has one (`ee-ravimiamet`).
A place a provider no longer lists loses its activity in the run that no longer
reads it.

### Minimisation and what is left out

- Read from the register: the provider's name and, per licence, its number,
  validity, kind of licence and of hospital, and its places of activity with
  their address and services. **Never read into a row, so never stored**: the
  Business Register code, the legal (seat) address and every health worker (the
  `tootajad` element is cut out of each record before anything else is read).
  The legal address is only compared with the places, to tell the main one.
- The main place of a provider with several (341 in November 2026), whose town
  gives the page its title, breadcrumb and JSON-LD address
  (`packages/etl/src/sources/ee/main-site.ts`): the register writes the places
  licence by licence, the first often a branch (Viljandi Haigla's office in
  Tartu). The main place is, in order, the one at the legal address or in its
  building (`Tiigi tn 8/1` for `Tiigi tn 8`), one in a town the name names
  ("Viljandi Haigla", "Tallinna Lastehaigla", "Raplamaa Haigla"), the one more
  licences name, one in the legal address's town, the one with more services,
  then the register's first. On the register of 30 November 2026: the legal
  address 209, its building 20, the name's town 3, licences 22, the seat's town
  35, services 10, the register's order 42 (ties). Its activity carries
  `role_code = 'main'`, which `recomputeDerived` ranks first; every place stays
  on the page and in its own town's listings. Licences come before the seat's
  town: a sole trader's legal address is often their home.
- Read from the pharmacies' export: name, address, address id, kind, licence
  number, place of business code and phone. **Never read**: the responsible
  pharmacist (`Pädev isik`), fax, e-mail and licence holder. A number shared by
  more than three pharmacies is a chain's and is dropped (`MAX_PHONE_OWNERS`).
  The register publishes no phone for providers.
- Names: the legal form at the start or end is dropped (`OÜ`, `AS`, `SA`, `MTÜ`,
  `TÜ`, `UÜ`, `FIE`, written out or not: "Sihtasutus Ida-Viru Keskhaigla" →
  "Ida-Viru Keskhaigla"), as Germany drops `GmbH`; a name the register writes in
  capitals only is re-cased word by word ("SIHTASUTUS AHTME HAIGLA" → "Ahtme
  Haigla"), abbreviations such as `HIV` kept; mixed case is printed as published
  ("Erapolikliinik PRAXIS"); quotes around the whole name go with the legal form
  (`aktsiaselts "Põlva Haigla"` → "Põlva Haigla").
- Kinds (`eeProviderKind`, `packages/core/src/taxonomy/ee.ts`), the first that
  applies: a hospital (a specialist care licence of a regional, central, general,
  local, special or rehabilitation hospital), a family practice (a general
  practice licence), a dental clinic (specialist care whose every service is
  dental, oral and maxillofacial day surgery included, or anaesthesia, `T0289`
  and `T0266`, which a dental clinic holds to sedate its patients: Tallinna
  Hambakliinik, Kesklinna Hambakliinik), another specialist provider (a chain
  of many specialties with dental clinics among its places, such as Meliva,
  stays one: a provider is one page under one kind), then nursing care (nursing hospitals
  included), midwifery, physiotherapy, psychological treatment and speech
  therapy. A provider whose only licences are ambulance services is not listed
  (`skipped["ambulance only"]`).
- Places of activity left out: those whose only services are school health
  (`T0001`, a school nurse's office for its pupils) or ambulance (`T0014`), and
  those without a county and municipality (mobile units: "Eesti Vabariik
  (mobiilne …)"). A provider left with none is not listed (`skipped["no place a
patient visits"]`). Of several addresses written as one ("Aia tn 7 // Uus tn
  12"), the first is kept.
- Licences not in force on the run's day (`--as-of`, default today in Tallinn)
  are not read; the register holds none today.
- Pharmacies: general pharmacies (üldapteek) only; hospital pharmacies serve their
  wards and veterinary ones animals (`skipped`).
- Qualifications (`source`): `tegevusluba` (each licence's number and kind),
  `haiglaliik` (the kind of hospital), `teenus` (each service of the kept places,
  as the register names it), and for a pharmacy `apteegi-tegevusluba` (the State
  Agency of Medicines' licence number).
- GDPR objections: the rows of a suppressed key are dropped while parsing
  (`stats.suppressedLines`), and the purge of #116/#118 runs in the merge, as in
  the other markets.

### Places and precision

Places (`directory.places`, `country = 'EE'`), from the Land Board's settlements'
shapefile (`asustusyksus_shp.zip`, the table in Windows-1257, the polygons in
L-EST97), imported once:

- **regions**: the 15 counties (`0037` Harju maakond); no listing pages;
- **departments**: the 78 municipalities (`0784` Tallinn, `0793` Tartu linn,
  `0653` Rae vald), named and slugged as EHAK names them (`tartu-linn`,
  `rae-vald`);
- **communes**: the 4,715 settlements (towns, small towns, boroughs, villages)
  and the districts of Tallinn and Kohtla-Järve (`Kesklinna linnaosa`), slugged
  unique within their municipality. A municipality that is one town (Keila,
  Loksa, Maardu, Narva, Rakvere, Sillamäe, Viljandi, Võru) has that town as its
  only settlement, under the municipality's own code: like Paris, its city page
  is its municipality's.

A settlement's point is an interior point of its largest ring
(`interiorPoint`), converted from L-EST97 in code (`src/sources/ee/lest97.ts`,
the Lambert conformal conic formulas, equal to PostGIS's `ST_Transform` from
EPSG:3301 to the millimetre); municipalities and counties take the centre of
their settlements.

A place of activity is placed (`placeAddress`, `src/sources/ee/places.ts`) by
the names of its address, which the register writes as the address data system
normalizes them (`Tartu maakond, Tartu linn, Tartu linn, Ülase tn 16`): the
settlement it names within its municipality, else the municipality's town of the
same name (`Harju maakond, Keila linn, Pargi tn 2b`). It is **located** at the
address data system's point of that full address (a pharmacy first by its
address id): `geo_precision = 'address'`, `geo_source = 'source'`, a map pin and
the ADS postcode. An address the file does not have (a village named alone, a
building's own name) is located at its settlement's centre (`'city'`,
`'centroid'`, no pin, no postcode). A place whose settlement cannot be told is
left out. The address prints the street and number, then the postcode and the
place as a postal address names it: a town without the word "linn" (`Tartu`,
`Kuressaare`), a city district by its city (`Tallinn`, `Kohtla-Järve`), a small
town or village as named (`Haabneeme alevik`). No geocoder is called.

### Guards

Per source (`checkEeSource`): quarantine within 1%; floors of lines and rows
(`medre` 150 and 100, `apteegid` 60 and 50; never approvable); the register's
extract date (`hetk`) never older than the last imported (never approvable); at
most 10% more or fewer providers and 30% more or fewer bytes than the last
successful run that read it (approvable). A source that cannot be fetched, read
or pass its floors is left out and keeps its rows (they are not counted
missing); the run imports the other and exits `3`. The address file locates
both: when it cannot be fetched or read (or holds fewer than 500,000 lines) the
run fails and the pages stay as they are. After placing (`checkEePlaces`): 95%
of the places in their settlement and 80% at their address (approvable). Then
the breakers on Estonia's own pages, as everywhere.

**Absences** (`EE_MISSING_RUNS`): a provider or pharmacy missing from its
source twice in a row is removed. A claimed page is kept and counted for review.

### Schedule and monitoring

The scheduler runs `etl:ee $ETL_EE_SCHEDULE_ARGS` every Thursday at 03:30 UTC
(`docker/crontab`), when no other import runs. The register is rebuilt every day
(its file never repeats itself), so a weekly run always imports; the run takes a
few seconds after its downloads (45 MB). Alert on exit codes 1, 2 and 3, and
when the extract read (`stats.sources.medre.edition`) is more than a week old.

```sql
-- Estonia's last runs: status, extract, per-source counters, placement and totals.
SELECT id, status, finished_at, stats -> 'sourceErrors' AS errors,
	stats -> 'sources' -> 'medre' -> 'edition' AS extract, stats -> 'batch' -> 'placement' AS placement,
	stats -> 'totals' AS totals
FROM directory.etl_runs WHERE source = 'ee' ORDER BY id DESC LIMIT 5;
```

### Measured run (files of 27 November 2026)

Laptop, local PostGIS 17, fresh database, the real files (downloaded once into a
scratch directory), offline:

|            |                                                                                                                                                                                                                                  |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duration   | places 0.9 s; dry run 5.5 s (reading the address file 3.4 s, read models 0.7 s), peak RSS 0.29 GB                                                                                                                                |
| Register   | 1,570 providers read, 1,518 listed: 7 ambulance services only, 45 with no place a patient visits (school health, ambulance, mobile units); 507 school-health or ambulance places and 55 mobile places left out; none quarantined |
| Pharmacies | 495 rows, 469 general pharmacies listed (25 hospital and 1 veterinary pharmacy left out); 468 with a phone, none shared by more than three, 1 unreadable                                                                         |
| Kinds      | hospitals 33 · family practices 391 · dental clinics 436 · specialist care 449 · nursing care 92 · midwifery 3 · physiotherapy 84 · psychological treatment 16 · speech therapy 13 · pharmacies 469 (1,986)                      |
| Places     | 2,755 sites (341 providers have several), all in their settlement: 2,722 at their address, 33 at their settlement's centre; 1 place left out (unknown settlement), so 1 provider unlisted                                        |
| Indexable  | 1,986 provider pages; 373 indexable listing pages of 1,138                                                                                                                                                                       |
| Places     | 15 counties, 78 municipalities, 4,715 settlements (EHAK, 1 November 2026)                                                                                                                                                        |

**Re-measured (files of 30 November 2026, #222).** 27 of 1,518 providers move from specialist
care to dental clinics (their only other service is anaesthesia or oral and maxillofacial day
surgery: Tallinna Hambakliinik, Kesklinna Hambakliinik, Kliinik32…). Meliva, a chain of some 50
specialties whose dental clinics are a few of its 30 places, stays a specialist provider.

### Local development

```sh
bun run etl:places --country ee --source-dir packages/etl/fixtures/ee   # synthetic places
bun run etl:ee --source-dir packages/etl/fixtures/ee --offline          # synthetic data
bun run --cwd packages/etl fixtures:ee                                  # regenerate the fixtures
```

`packages/etl/fixtures/ee` holds **synthetic** files in the sources' exact
formats (`od_asutused.xml`, `apteekide_koondandmed.csv` with its BOM and quoting,
`sihtnumbrid.zip` with points in L-EST97, `asustusyksus_shp.zip` with its table in
Windows-1257) for eleven real settlements of six counties drawn as small squares
around their real centres, generated deterministically by
`packages/etl/fixtures/generate-ee.ts`: made-up providers of every kind, a
hospital with a nursing licence, a village named alone, a school nurse's office
and a mobile unit, an ambulance service, an ended licence, a broken licence
number, an unknown municipality, a single-town municipality's address without a
settlement, a hospital and a veterinary pharmacy, a pharmacy whose address id is
gone, a chain's shared number, and made-up health workers, registry codes, legal
addresses, pharmacists, e-mails and holders (to check they are never stored),
with filler rows above the floors. Never commit real rows.
`test/ee-integration.test.ts` imports them next to the French fixtures: France
untouched both ways, names, kinds, licences, services and nothing unneeded
stored, placement and precision, read models without county listings,
idempotence, a dry run, an older extract refused, an unreadable source left out,
a missing address file failing the run, absences after two runs, objections, the
breaker and `--approve`.

## Poland

`etl:pl` builds Poland's directory (`/pl`) from RPWDL, the register of entities
performing medical activity (issue #164,
[ADR 0002](./adr/0002-multi-country.md#poland-pl)). Everything above about roles,
ownership, the outbox and `--approve` applies; this section says what differs.

```sh
bun run etl:places --country pl   # once (etl:pl does it on its first run), then yearly
bun run etl:pl                    # weekly (the register is published daily: an unchanged export is skipped)
bun run etl:pl --dry-run          # everything, then roll back
bun run etl:pl --as-of 2026-11-27 # read the register for another day (default: today in Warsaw)
bun run etl:pl --approve=<run_id> # accept what a blocked run reported
```

A Polish page is a **healthcare establishment** (zakład leczniczy) of a
healthcare entity (podmiot leczniczy), the register's unit of care at one or more
addresses: a hospital, a primary care or specialist clinic, a dental clinic, a
hospice, a care home, a sanatorium, a laboratory. Its places of care are the
distinct addresses of its active units (jednostki) and cells (komórki). The
register's other part, the **individual and group practices** of doctors,
dentists, nurses, midwives and physiotherapists (praktyki zawodowe), is never
read: listing named practitioners without their consent waits for a Polish legal
opinion (NSA III OSK 1052/21; see the ADR and ROADMAP.md).

### Sources

Verified on 27 November 2026 on dane.gov.pl (through its API), eTERYT and
geoportal.gov.pl. Their attributions are printed on every page and on the data
sources page (`/pl/dane`) and kept in `poland.registries`
(`packages/core/src/country/pl.ts`).

| Source                                                                                   | Distribution                                                                                                                                                                                                                           | Licence, format, update                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RPWDL, healthcare entities (Centrum e-Zdrowia; dane.gov.pl dataset 728)                  | `https://api.dane.gov.pl/resources/70070/file` (a stable link to the nightly copy; Centrum e-Zdrowia serves the same ZIP at `rpwdl2.ezdrowie.gov.pl/api/rpwdl-public-resource/ledgers-zip/initial?…activityType=HEALTHCARE_PROVIDER…`) | **CC BY 4.0** with the reuse condition of art. 15 ust. 1 pkt 1 of the open data act (the source, the time of production and the time of obtaining); a ZIP of `;`-separated, quoted UTF-8 CSV files (`NULL` for empty), 35 MB (300 MB inflated); daily, "stan rejestru aktualny na 24:00 poprzedniego dnia" |
| TERYT: TERC, the official file (Główny Urząd Statystyczny)                               | eTERYT's page of the full files, whose form serves `TERC_Urzedowy_{date}.zip` (posted back as its "Pobierz" button does: no login, no CAPTCHA)                                                                                         | public and free ("jawny… bezpłatnie wszystkim użytkownikom"), CC BY 4.0 on the GUS portal; a CSV of 4,360 rows, `STAN_NA` 2026-01-01; places import only                                                                                                                                                   |
| PRG: administrative units (Główny Urząd Geodezji i Kartografii; dane.gov.pl dataset 726) | `https://opendata.geoportal.gov.pl/prg/granice/00_jednostki_administracyjne.zip`                                                                                                                                                       | **CC BY 4.0**, material of the State Geodetic and Cartographic Resource, free (geodetic law art. 40a ust. 2 pkt 1 lit. a), the source stated (art. 40c ust. 3); polygon shapefiles in ETRS89 degrees, 377 MB, weekly; only `A03_Granice_gmin` (2,479 gminas) is read; places import only                   |

`ETL_PL_URL`, `ETL_PL_TERC_URL` and `ETL_PL_PRG_URL` override them. The export's
`Info.txt` gives the date and time the report was generated ("Raport wygenerowany
na podstawie danych w systemie RPWDL z dnia 2026-11-27 00:00:00"): the run records
it as the file's date (`files.rpwdl.lastModified`, `stats.producedAt`), the time of
production a page's attribution states, next to the time of obtaining (the day of
the run). RPWDL also publishes the struck-off entities (`activeLedgers=false`):
not read.

### Identifiers

One scheme, `PL-RPWDL`: the establishment number `ID ZOZ`, and the page URL ends
with it (`/pl/placowka/przychodnia-przykladowa-900001`; the reference
`pl:900001`). A site is one address of the establishment's units and cells, keyed
by the establishment number and a hash of its TERYT, SIMC, street, building and
flat (`290629:3f2a9c01d4`), the activity `{ID ZOZ}@{site}`. The entity's register
book number, NIP and REGON are never used: a sole trader's identify a person.

### Kinds and fields

`classifyPlEstablishment` (`packages/core/src/taxonomy/pl.ts`) reads an
establishment's kind from its kind of activity (`Rodzaj działalności`: `1`
hospital care, `2` inpatient care outside hospitals, `3` outpatient care; a
misprinted or empty one from the cells) and the part VIII codes of its active
cells (the ministry's identification codes, `kodResortVIII`):

- `1`: a hospital (`szpitale`), a sanatorium when its only wards are spa wards;
- `2`: a hospice (`hospicja`) when it has an inpatient hospice or a palliative
  day centre (2182–2185, the withdrawn 5180), else a care home
  (`zaklady-opiekuncze`, ZOL and ZPO), a sanatorium (`sanatoria`), an addiction
  treatment centre (`leczenie-uzaleznien`), a hospice (home hospice teams
  2180–2181 or a palliative ward 4180), else other inpatient care
  (`opieka-stacjonarna`);
- `3`, in this order: a hospice when hospice care is its main activity, a primary
  care clinic with a doctor (`przychodnie-poz`), night and holiday care
  (`nocna-pomoc-lekarska`), a specialist clinic, a dental clinic (`stomatologia`),
  rehabilitation (`rehabilitacja`), nurses and midwives (`pielegniarki-i-polozne`),
  diagnostics (`diagnostyka`), else another outpatient establishment
  (`inne-placowki`). Hospice care is the main activity of an establishment with a
  home hospice team and no primary care doctor's, night care or dental cell, at
  most two specialist clinics besides those a hospice runs (palliative medicine,
  pain, chronic wounds, lymphoedema, speech therapy, psychology, home oxygen,
  nutrition) and at most five rehabilitation cells: a GP clinic or a
  multi-specialty clinic that also runs a home hospice team stays a clinic (issue
  #224; on the export of 29 November 2026, 188 establishments left `hospicja`,
  113 of them for `przychodnie-poz`, and 11 palliative wards and inpatient
  hospices joined it: 673 hospices became 496).

A specialist clinic of one or two of the 24 fields with a listing
(`PL_SPECIALTIES`: `poradnie-kardiologiczne`, `poradnie-ginekologiczne`…) is listed
under the most specific; a clinic of three fields or more, or of fields without a
listing, under `przychodnie-specjalistyczne`. Left out, counted in
`stats.sources.rpwdl.skipped`: establishments whose only cells are school nurses,
emergency or sanitary transport teams, or blood banks; closed establishments
(`Data zakończenia działalności` on or before `--as-of`), establishments not yet
open, and those of a struck-off or closed entity. A unit or cell that has ended,
or is suspended on the day, is not active. Every cell kind is stored as a
qualification (`source = 'komorka'`, the dictionary's label), with the kind of
activity (`rodzaj`), the beds (`lozka`), the ownership (`forma`: public for an
SP ZOZ, a budget unit, a research institute or a company at least 51% public)
and, for an operator that is not a natural person, the entity's name
(`podmiot`).

Each place of care is listed by its **own** cells, not by the establishment's
(issue #283): `classifyPlSite` reads the cells at its address, else those of the
units there. A laboratory network whose one GP clinic made it a GP clinic lists
its GP clinic among the GP clinics and its collection points among the
laboratories; a hospital's clinic in another town is listed as a clinic there; a
place whose only cells are emergency or transport teams, school nurses or blood
banks (an ambulance base) is a `non_clinical` activity, neither shown nor listed.
The import writes the listing on the activity (`activities.listing_slug`), which
`refresh_landing_pages()` reads before the page's own (migration 0047). An
outpatient establishment's page takes the kind most of its places are
(`plEstablishmentKindOfSites`), its own on a tie; a hospital or other inpatient
establishment keeps its own. Because a page can be listed under several kinds in
one place, the hubs, the directory and the homes' tiles count from
`directory.place_counts` (distinct pages per place and per market), never from
the sum of a place's listings.

A page shows its first 20 places of care in full (`PLACES_SHOWN`, every market)
and sums up the others by region (by department where a market has no regional
listings) and listing, each line a link to that listing: ALAB's 830 collection
points made a 3.1 MB page.

The search finds an establishment by its operator's name too: the register
names many hospitals after their entity ("Szpital", Miodowa 14, of "Szpital
Powiatowy w Zawierciu"; "Uniwersyteckie Lecznictwo Szpitalne" of "Szpital
Uniwersytecki w Krakowie"). `refresh_search_docs()` (migration
`0036_pl_operator_search.sql`) appends the `podmiot` fact to the establishment's
`search_docs.name_norm`, which the name search and the "Qui ?" suggestions
match; the name shown is the establishment's own. A natural person's entity has
no `podmiot` fact, so no person's name is indexed.

### Minimisation and what is left out

- Read from the files: the entities' book id, legal form, name, activity dates;
  the establishments' number, kind, name, address, phone and dates; the units'
  and cells' address, phone, part VIII code and label, beds and dates. **Never
  read into a row, so never stored**: the entities' NIP, REGON, register book
  number, seat, phone, e-mail and website; every e-mail address and website; the
  services (`swiadczenia.csv`), inspections and accreditations.
- **Natural persons.** 11,259 entities are sole traders (forms `0700`, `0702`),
  whose business name is their first and last name; partnerships (`08xx`–`12xx`)
  usually name their partners. Their entity name is never stored, nor their
  units' names. The page is named after the establishment, whose name loses the
  person's name where the entity's name gives it (`src/sources/pl/names.ts`):
  first names are learnt from the register itself (common among natural persons,
  rare among companies), the surname is the word after or before one, a business
  word (by its stem, "stomat", "med", "dent", "gabinet"…, or by how often the
  companies use it) is never a name, initials and spaced hyphenated surnames are
  read, and an entity named by a foreign name alone has its whole name taken out;
  the professional titles left before it go too ("lek. stom."). A name that was
  the person's only is replaced by the establishment's address. The rule is
  best-effort: some names slip through (a plural family name, a surname alone,
  "Nowak i Partnerzy"), and some brand words go with a name; the article 14
  notice and removal on objection cover them
  (`stats.sources.rpwdl.counters.namesStripped`, `namedByAddress`,
  `naturalPersons`).
- A published number is stored as the place's only when at most three
  establishments carry it (`MAX_PHONE_ESTABLISHMENTS`): a laboratory network prints
  its call centre's number on its collection points (`counters.sharedPhones`).
- Quarantined lines keep their establishment number only (never a name).
- GDPR objections: the suppressed establishments are dropped before staging, and
  the purge of #116/#118 runs in the merge, as in the other markets.

### Places and precision

Places (`directory.places`, `country = 'PL'`), from TERC and PRG, imported once:

- **regions**: the 16 voivodeships (`12`), named `województwo małopolskie`,
  slugged by their adjective (`malopolskie`), with listings of their own
  (migration `0030_pl_market`: each voivodeship has its branch of the National
  Health Fund and its wojewoda keeps the register);
- **departments**: the 380 powiats (`1206`), named the way people say them
  (`powiat krakowski`), the 66 cities with powiat rights by their city (`Kraków`,
  `1261`);
- **communes**: the 2,479 gminas, coded by TERYT with their kind (`1206113`); a
  rural gmina named like another gmina of its powiat reads `Bolesławiec (gmina
wiejska)`. A city with powiat rights is a powiat and a gmina at once
  (`1261011`): like a kreisfreie Stadt, its city page is its powiat's (the web app
  skips a gmina of a powiat numbered from 61). Each gmina's centre is an interior
  point of its boundary in PRG (the centroid of its largest ring when inside the
  gmina, holes counted: a rural gmina often surrounds its town; else the middle of
  its widest stretch), in ETRS89 degrees.

No arrondissement: a town or the rural area of an urban-rural gmina (kinds `4`,
`5`) is read as its gmina (`3`), and a district of Warsaw (`8`) or a delegation
of Kraków, Łódź, Poznań or Wrocław (`9`) as its city, since two thirds of the
register's Warsaw units carry the city's code only. A site is placed (`stagePl`
in `src/merge-pl.ts`) in the gmina of its TERYT code, else the only gmina named
like its locality, else the powiat of its code, and located at its gmina's point
(`geo_source = 'centroid'`, `geo_precision = 'city'`, no map pin): the register
publishes no coordinates.

### Guards

Before the merge (`PL_LIMITS` in `src/guards.ts`):

- the ZIP is between 1 KB and 400 MB and holds the four CSV files with the
  register's columns; otherwise the run **fails** (one register: the pages stay);
- at most 1% of the establishments' lines quarantined, at least 1,000 lines and
  300 establishments imported (never approvable);
- at most 5% more or fewer establishments and 15% more or fewer bytes than the
  last successful run: otherwise **blocked** (approvable).

After staging: less than 98% of the sites placed in a gmina (`pl.places`) blocks
the run (approvable). After the merge, the circuit breakers and the orphan check
apply to Poland's own pages only.

### Schedule and monitoring

The scheduler runs `etl:pl $ETL_PL_SCHEDULE_ARGS` every Tuesday at 04:30 UTC, when
no other import runs (`docker/crontab`; one advisory lock for every import). Exit
codes: 1 failed, 2 blocked. Alert on both and on the import age above 10 days (the
export is daily, so most weeks bring a change).

```sql
-- Poland's last runs: status, the report's date, placement, minimisation and totals.
SELECT id, status, finished_at, files -> 'rpwdl' ->> 'lastModified' AS produced,
	stats -> 'staged' AS staged, stats -> 'sources' -> 'rpwdl' -> 'counters' AS counters,
	stats -> 'totals' AS totals
FROM directory.etl_runs WHERE source = 'pl' ORDER BY id DESC LIMIT 5;
```

### Measured run (export of 27 November 2026)

Laptop, local PostGIS, fresh database, the real files downloaded that day (the
run quoted in the pull request):

|                 |                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duration        | places 1 s (from the downloaded files); dry run 37 s (parse 5.7 s, read models 12 s), peak RSS 0.4 GB in the parse                                                                                                                                                                                                                                                                                                  |
| Lines           | 37,888 establishments: 34,072 imported, 2 quarantined (no place of care); left out 3,100 closed, 75 not yet open, 2 of struck-off entities, 350 emergency or transport teams only, 260 school nurses only, 27 blood banks only                                                                                                                                                                                      |
| Establishments  | przychodnie-poz 7,076 · stomatologia 5,521 · specialist clinics 8,775 (3,546 of many fields; e.g. ginekologiczne 642, okulistyczne 628, zdrowia psychicznego 592) · inne-placowki 5,275 · rehabilitacja 2,294 · szpitale 1,372 · diagnostyka 986 · pielegniarki-i-polozne 756 · hospicja 674 · zaklady-opiekuncze 515 · opieka-stacjonarna 297 · sanatoria 217 · nocna-pomoc-lekarska 192 · leczenie-uzaleznien 122 |
| Natural persons | 17,681 establishments of a natural person or a partnership of them; 4,258 names without the person's, 64 named after their address                                                                                                                                                                                                                                                                                  |
| Phones          | 57,429 sites with a number; 2,262 shared numbers left out, 610 not plausible                                                                                                                                                                                                                                                                                                                                        |
| Sites           | 61,408, all at their gmina's point: 61,147 placed by TERYT code, 169 by locality name, 92 in their powiat only, none unplaced                                                                                                                                                                                                                                                                                       |
| Indexable       | 34,072 establishment pages; 7,036 indexable listing pages of 20,499                                                                                                                                                                                                                                                                                                                                                 |
| Places          | 16 voivodeships, 380 powiats, 2,479 gminas, every gmina located                                                                                                                                                                                                                                                                                                                                                     |

### Local development

```sh
bun run etl:pl --source-dir packages/etl/fixtures/pl --offline --as-of 2026-11-27   # synthetic data
bun run --cwd packages/etl fixtures:pl                                               # regenerate the fixtures
```

`packages/etl/fixtures/pl` holds a **synthetic** export in the register's exact
format (`rpwdl.zip`: the four CSV files and `Info.txt`), a small TERC file
(`terc.csv`: three voivodeships, five powiats, eight gminas and their parts, real
codes and names) and a small PRG archive (`prg-jednostki-administracyjne.zip`:
made-up square boundaries, a rural gmina surrounding its town), generated by
`packages/etl/fixtures/generate-pl.ts`: made-up establishments and sole traders
(establishment numbers from 900001, tax and statistical numbers from 99), made-up
streets, seats and e-mail addresses ending in `example.invalid` (to check they are
never stored), a laboratory sharing one number, a closed establishment and one of
a closed entity, school nurses only, and 1,000 dental clinics above the floors.
Never commit real rows. The anchors the end-to-end tests use: `900001` Szpital
Przykładowy (Warszawa), `900002` a sole trader's dental clinic in Kraków (her
name taken out), `900003` a cardiology clinic in Skawina, `900004` a primary care
clinic at two places in Bolesławiec's two gminas, `900005` objected to in the
integration test. `test/pl-integration.test.ts` imports them next to the Czech
fixtures: Czechia untouched, nothing of a natural person stored, placement by
code, voivodeship listings, idempotence, an unreadable export, absences,
objections, the breaker and `--approve`.

## Norway

`etl:no` builds Norway's directory (`/no`) from the Brønnøysund Register
Centre's Central Coordinating Register for Legal Entities (Enhetsregisteret):
its establishments (underenheter) registered under a health or pharmacy industry
code (issue #172, [ADR 0002](./adr/0002-multi-country.md#norway-no)). Everything
above about roles, ownership, the outbox and `--approve` applies; this section
says what differs.

```sh
bun run etl:places --country no   # once (etl:no does it on its first run), then when the division changes
bun run etl:no                    # weekly (the register's files are rebuilt every night)
bun run etl:no --dry-run          # everything, then roll back
bun run etl:no --approve=<run_id> # accept what a blocked run reported
```

A Norwegian page is an **establishment**: a physical place of business with its
own organisation number, location address and main industry code, owned by a
main entity (a health trust, a municipality, a company). People are **never
listed**: a sole proprietorship (enkeltpersonforetak) is named after its owner,
and so are many one-doctor companies; both are left out by the filters below.
The register is a business register, not a licence register: an industry code
is what the undertaking declared, so the filters decide what is a place of care.

### Sources

Verified on 27 November 2026 on the publishers' pages, the API documentation and
Geonorge's metadata catalogue (`kartkatalog.geonorge.no/api/getdata/{uuid}`).

| Source                                                                | Distribution                                                                                                                                                                      | Licence, format, update                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Enhetsregisteret: underenheter (Brønnøysundregistrene)                | `https://data.brreg.no/enhetsregisteret/api/underenheter/lastned/csv` ("Last ned totalbestand av underenheter i csv format")                                                      | **NLOD 2.0** (the API documentation: "License: Norsk lisens for offentlige data (NLOD)"; brreg.no: "Dataene i tjenesten er lisensiert med Norsk lisens for offentlige data (NLOD)"); gzipped CSV, 62 MB, 873,697 establishments; produced every night at about 05:00 |
| Enhetsregisteret: enheter (Brønnøysundregistrene)                     | `https://data.brreg.no/enhetsregisteret/api/enheter/lastned/csv`                                                                                                                  | **NLOD 2.0**; gzipped CSV, 155 MB, 1,182,050 entities; nightly. Read for the owners of the establishments kept only                                                                                                                                                  |
| Matrikkelen – Adresse (Kartverket), the cadastre's official addresses | `https://nedlasting.geonorge.no/geonorge/Basisdata/MatrikkelenAdresse/CSV/Basisdata_0000_Norge_4258_MatrikkelenAdresse_CSV.zip`; metadata `f7df7a18-b30f-4745-bd64-d0863812350c`  | **CC BY 4.0** (the metadata record's constraint, "Åpne data"); one `;` CSV in a ZIP, 152 MB (813 MB inflated), 2,605,320 addresses with their postcode and point in EUREF89 (EPSG:4258); updated continuously, extract of 21 November 2026                           |
| Administrative inndelinger: fylker og kommuner (Kartverket)           | `https://ws.geonorge.no/kommuneinfo/v1/fylkerkommuner`; metadata `3fcce35c-759b-4c6e-adb9-f03478c6fb72` (the API) and `041f1e6e-bdbc-4091-b48f-8a5990f3cc5b` (the municipalities) | open data, "no conditions apply" for the API; the municipalities **CC BY 4.0**, credited as such; JSON, 270 kB, 15 counties and 357 municipalities with a point inside each; places import only                                                                      |

`ETL_NO_UNDERENHETER_URL`, `ETL_NO_ENHETER_URL`, `ETL_NO_ADRESSER_URL` and
`ETL_NO_PLACES_URL` override them. The full files are the way the register's
documentation gives for a copy: its search API stops at 10,000 results
(`(page+1)*size`), and no rate limit, login or CAPTCHA stands in the way.

**Licences and attributions** (`norway.registries`, printed on the data sources
page and the pages built from them):

- The register: **NLOD 2.0**, whose § 5 asks to name the licensor as it says,
  else «Inneholder data under Norsk lisens for offentlige data (NLOD)
  tilgjengeliggjort av [lisensgiver]», with a link to the licence and the
  source, and to say when the data was changed. Brønnøysundregistrene specifies
  no wording, so every page prints «Inneholder data under Norsk lisens for
  offentlige data (NLOD) tilgjengeliggjort av Brønnøysundregistrene; endret av
  Apercura». NLOD § 3 does not cover personal data "unless there is a legitimate
  basis for the disclosure and further processing": one more reason the import
  lists establishments, never people.
- Kartverket's addresses and municipalities: **CC BY 4.0**, credited "Adresser:
  © Kartverket, CC BY 4.0" and "Fylker og kommuner: © Kartverket, CC BY 4.0".

**Not used**: the Norwegian Medical Products Agency's (DMP) list of pharmacies
("Landets apotek", 1,070 licences, no street addresses): no licence is stated on
dmp.no, so it is not republished (a request is in
[`data-requests/no.md`](./data-requests/no.md)); Helsedirektoratet's register of
health personnel (HPR), closed to bulk reuse; the GP lists (fastlegeordningen),
not open data; Norsk helsenett's address register, for members of the health
network only.

### Identifiers

One scheme, `NO-ORGNR`: the **establishment's** own organisation number (nine
digits, a modulus 11 check digit, verified before any lookup). The page URL ends
with it (`/no/virksomhet/eksempel-legesenter-910000039`), the reference is
`no:910000039`, and the page prints it as Norway writes it (`910 000 039`). An
establishment's number never names a person: sole proprietorships are not
listed.

### What is kept, and why

Read from the establishments' file, by header name: organisation number, name,
main industry code and its description, auxiliary unit code (whether it is set),
location address (street lines, postcode, post town, municipality number,
country), closure date, owner, and the `telefon` number. Never read: e-mails, mobile numbers (`mobil`, often a
person's), websites, postal addresses, staff numbers, registration dates. From
the entities' file, for the owners of the establishments read: name, legal form,
and whether it is bankrupt or being wound up.

The industry codes read (SN2025, Statistics Norway's NACE) and the listing each
gives:

| Code                   | Description                                                               | Listing (`/no/…`)                                                        |
| ---------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 86.101                 | Somatiske sykehustjenester                                                | `sykehus`; `legevakter` when named a legevakt                            |
| 86.102, 86.103, 86.104 | Psychiatric hospitals (adults, children), specialised addiction treatment | `psykisk-helsevern`                                                      |
| 86.210                 | Allmennlegetjenester                                                      | `legekontorer`; `legevakter` when named a legevakt, `legeakt`, `Akutten` |
| 86.221, 86.222         | Specialist medical practice, psychiatric practice                         | `legespesialister`                                                       |
| 86.230                 | Tannlegetjenester                                                         | `tannklinikker`                                                          |
| 87.102                 | Sykehjemstjenester                                                        | `sykehjem`                                                               |
| 47.730                 | Detaljhandel med apotekvarer                                              | `apotek`                                                                 |

A **legevakt** (`noKindOf`, `packages/core/src/taxonomy/no.ts`) is an
establishment named one under the GP code or under the hospital code, whoever
runs it: a municipality (`Legevakten i Oslo`), an inter-municipal company, or a
health trust (`Oslo universitetssykehus HF Oslo legevakt`, 86.101). The
register's misspelling `legeakt` counts (`Kongsvinger kommune Glåmdal
interkommunal legeakt`), and so does a GP code's unit named `Akutten` (`Harstad
kommune - Akutten`, Harstad's inter-municipal legevakt); never a dental
(`Tannlegevakt`) or psychiatric one (`Psykiatrisk legevakt`, mental health
care), nor a pharmacy at a legevakt.

Physiotherapy (86.950), psychologists (86.930), ambulances, health stations and
the other codes are not read yet (ROADMAP.md): they are mostly sole
proprietorships. An establishment under a listed code is kept only when
(`exclusionOf`, `src/sources/no/filters.ts`, in this order; `stats.skipped`
counts each reason):

1. its owner is known and is **not a sole proprietorship** (`ENK`;
   `sole-proprietorship`, `owner-unknown`);
2. neither it nor its owner is **closed, bankrupt or being wound up**
   (`closed`, `winding-up`);
3. it has a **location address in Norway** (`no-address`);
4. its name names **no holding, investment, consulting, property, locum,
   purchasing, IT, building or administrative unit**, nor a bankrupt's estate
   (`not-a-place-of-care`: a health trust registers its purchasing and IT units
   under hospital codes); nor, whoever owns it, a **kitchen, canteen or meal
   service** (`Sentralkjøkkenet`, `Felleskjøkkenet i Seljord kommune`,
   `Kjøkken og kantine`, `Matservice`: municipalities register them under the
   nursing home code), an **allocation or service office** (`Tildelingskontor`,
   `Bestillerkontor`, `Forvaltningsenheten`, `Serviceavdelinga`), a hospital's
   **patient hotel**, or the **prison health service** (`Fengselshelsetjenesten`,
   a prison's dental clinic or psychiatric outpatient clinic: inmates only); a
   dental code's **dental laboratory** (`Tannteknikk`, `Dentallaboratorium`,
   `Tannproteser`) is no clinic either; nor a health trust's **administrative
   unit** (`Administrativ enhet`), **emergency call centre** (`AMK-sentral`),
   **research unit** (`E-helseforskning`, `Forskning og undervisning`; a street
   such as `Forskningsveien` is no research unit) or laboratory quality service
   (`Noklus`); nor a municipality's **on-call service for its nursing homes**
   (`Sykehjemslegevakt Stavanger`: no patient walks in) or a **legevakt's car**
   (`Skien kommune legevaktbil`, `bil` as a whole word); and an establishment the
   register marks as an **auxiliary unit**
   (`hjelpeenhetskode`: a head office, office services, a canteen, IT, serving
   its owner's other units: `Finnmarkssykehuset HF Administrativ enhet
   Kirkenes`, `Helse Midt-Norge RHF Helseplattformen`, `Apotek 1 Gruppen
   servicekontor`, `Nordlandssykehuset HF Foretaksstab/støttestjenester`) is
   kept only when its name names a place of care, its health trust's hospital
   name aside (`auxiliary-unit`; `Vatne legekontor` registered its own office as
   one);
5. its name is **not a person's practice** (`named-after-a-person`): a word
   naming a profession or a title on its own (`Lege Ola Nordmann AS`,
   `Dr. Hansen AS`, `Øyelege Kari Nordmann AS`, `Oralkirurg Kari Nordmann AS`,
   `Tannlege Kari Nordmann`, misspelt `Tannelge` too; never a compound such as
   `legesenter` or `øyelegekontor`), or the plural first (`Legene Hansen og
Berg`, `Tannlegene Nordmann`, `Tannpleierne Bakke og Nesdal`; `Tannlegene i
Sentrum` is a place);
6. a GP, emergency, specialist or dental practice owned by anyone but a public
   body or a foundation (`KOMM`, `ORGL`, `KF`, `FYLK`, `FKF`, `STAT`, `SF`,
   `SÆR`, `IKS`, `KIRK`, `STI`) **names a place of care** (`legesenter`,
   `legekontor`, `klinikk`, `tannlegesenter`, `tannhelse`, `spesialistsenter`…;
   `no-place-of-care-in-name`); a dental practice may also name itself as dental
   clinics do (`Oris Dental`, `Tannhuset`, `Tannklinik` with one k,
   `Kjeveortopedi`, `Oralkirurgi`, `Tannmedisin`, `Melodent`, `Hvite smil`;
   `DENTAL_PLACE`, read for the dental code only); a pharmacy names an `apotek`
   (`not-a-pharmacy`).

A second establishment of the same kind, name and street in a municipality (a
practice registered by its company and by its partnership) is the same place:
the lower number is kept (`same-place`).

What remains can still be named after a person ("Klinikk Kleppe"): the privacy
notice gives the article 14 information and the objection form removes the page
for good. Minimisation:

- Names are printed re-cased (the register writes capitals only) with the
  trailing company form dropped (`AS`, `ASA`, `DA`, `ANS`, `NUF`, `SA`, `STI`,
  `BA`, `KF`, `IKS`, `FKF`), and `AS` or `ASA` inside the name too, between the
  company's name and its establishment's (`Volvat Medisinske Senter AS Storo` →
  `Volvat Medisinske Senter Storo`, #357); abbreviations stay (`HF`, `DPS`,
  `BUP`, `TSB`). Two units are told the same place by the trailing form alone.
- A unit of the somatic hospital code named a medical centre and not a hospital
  (`Volvat Medisinske Senter`) lists as a specialist practice (`noKindOf`, #357).
- An address line that is a care-of line (`c/o …`, which may name a person) is
  never kept (`counters.careOfLines`); a line naming a floor or an entrance is
  skipped for the street.
- A number shared by more than three establishments (a chain's switchboard) is
  dropped (`counters.sharedPhones`); one that is no Norwegian subscriber number
  too (`counters.invalidPhones`).
- Qualifications (`source`): `naeringskode` (the registered code and the
  register's description of it), and `eier` (the owner's number and name) only
  when the owner is a public body or a foundation (a health trust, a
  municipality, a county), never a company.
- GDPR objections: the rows of a suppressed number are dropped while parsing
  (`stats.suppressedLines`), and the purge of #116/#118 runs in the merge, as in
  the other markets.

### Places and precision

Places (`directory.places`, `country = 'NO'`), from Kartverket's counties with
their municipalities (`fylkerkommuner.json`), imported once:

- **departments**: the 15 counties of the 2024 reform (`46` Vestland), slugged
  `vestland`, `more-og-romsdal` (`slugifyNo`: `ø` → `o`, `æ` → `ae`, `å` → `a`);
- **communes**: the 357 municipalities (`4601` Bergen), each at the point
  Kartverket gives inside it (`punktIOmrade`), slugged unique within its county.
  Oslo is a county and a municipality (`0301`): like Paris, its city page is its
  county's. No regions, no migration: a county listing is a department listing.
- Names are Norwegian (`kommunenavnNorsk`: Kautokeino, Karasjok); the Sámi,
  Kven and Finnish official names come with the Sámi interface (ROADMAP.md).

An establishment is placed in the municipality its location address names
(`kommunenummer`); Svalbard (`21xx`) is no municipality and is left out. It is
**located** (`buildNoBatch`, `src/merge-no.ts`) at the cadastre's point of its
street address in that municipality, compared without case, punctuation or a
house number range (`Tunveien 5 - 7` → `tunveien 5`): `geo_precision =
'address'`, `geo_source = 'source'`, a map pin. An address the file does not
have (a building's name, a shopping centre) is located at its postcode's centre,
the mean of the postcode's address points (`'city'`, `'postcode'`, no pin), else
at the municipality's point (`'city'`, `'centroid'`). The address prints the
street, then the postcode and the post town (`2050 Jessheim`). No geocoder is
called.

The post town is the register's `poststed` (re-cased, stored as
`sites.commune_label`), which is often not the municipality the page is listed
in (Jessheim in Ullensaker, Kirkenes in Sør-Varanger, Sandvika in Bærum).
Migration `0049_own_town_lines` adds it to Norway's, Sweden's and Finland's
pages as `locality`, as `0033`, `0041` and `0042` do for Slovenia, Croatia and
the Netherlands, where it is not the municipality's name (so a page whose address
reads the same, in Oslo or Bergen, is not rewritten): the page, the listing
cards, the search results and the JSON-LD `addressLocality` read the same town
(`directory.writes_own_town` lists the markets, `directory.address_town` gives
the town, `OWN_TOWN_MARKETS` in `apps/web/src/lib/practitioner-view.ts` is the
same list). France is not listed: its commune label is the commune, the post
town anyway.

The search finds a town that is no municipality by GeoNames' other names
(`etl:place-names --country no`, see "Cities that are a region, and the places'
other names" above): Jessheim finds Ullensaker, Kirkenes Sør-Varanger. A name
typed whole ranks first in the suggestions, whether it is a place's own or
another of its names, so "Kirkenes" suggests Sør-Varanger before Birkenes.

### Guards

On the source (`checkNoSource`): quarantine within 1% of the establishments
under a listed code; floors of 100 establishments in the file and 100 kept, and
for a real download 500,000 establishments, 800,000 entities and 2,000,000
addresses (a truncated file; never approvable); at most 10% more or fewer
establishments kept and 30% more or fewer bytes than the last successful run
(approvable: a change of the filters or of the register's coding shows here
first). Norway has one source read from two files: when either cannot be
fetched or read, the run fails and the pages stay as they are; so does a run
without the address file. After placing (`checkNoPlaces`): 98% of the
establishments in their municipality and 75% at their address (approvable).
Then the breakers on Norway's own pages, as everywhere.

**Absences** (`NO_MISSING_RUNS`): an establishment missing from the register, or
no longer passing the filters, twice in a row is removed. A claimed page is kept
and counted for review.

### Schedule and monitoring

The scheduler runs `etl:no $ETL_NO_SCHEDULE_ARGS` every Friday at 03:30 UTC
(`docker/crontab`), when no other import runs. The register's files are rebuilt
every night, so a weekly run always imports; it takes about 10 seconds after its
downloads (370 MB, a few minutes). Alert on exit codes 1 and 2, and on a sharp
change of `stats.sources.brreg.skipped`.

```sql
-- Norway's last runs: status, counters, what the filters left out, placement and totals.
SELECT id, status, finished_at, stats -> 'sourceErrors' AS errors,
	stats -> 'sources' -> 'brreg' -> 'skipped' AS skipped, stats -> 'batch' -> 'placement' AS placement,
	stats -> 'totals' AS totals
FROM directory.etl_runs WHERE source = 'no' ORDER BY id DESC LIMIT 5;
```

### Measured run (files of 27 November 2026)

Laptop, local PostGIS 17, fresh database, the real files (downloaded once into a
scratch directory), offline:

|           |                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duration  | places 0.4 s; dry run 10 s (reading the register's two files 3.4 s, the address file 3.2 s, read models 1.2 s), peak RSS 0.47 GB                                                                                                                                                                                                                                                                  |
| Register  | 873,697 establishments; 25,832 under a listed code; 5,823 kept. Left out: 15,474 sole proprietorships, 2,471 practices without a place of care in their name, 1,220 named after a person, 622 holding, consulting or administrative units, 82 with an owner bankrupt or being wound up, 47 non-pharmacies, 51 without an address, 25 without a known owner, 17 registered twice; none quarantined |
| Kinds     | hospitals 191 · mental health and addiction 586 · GP offices 1,515 · emergency clinics 108 · specialists 348 · dental clinics 1,118 · nursing homes 916 · pharmacies 1,039 (5,821)                                                                                                                                                                                                                |
| Places    | 5,821 sites in their municipality (2 on Svalbard left out): 5,206 at their address (89%), 609 at their postcode's centre, 6 at their municipality's point; 1,753 with a phone (93 shared numbers and 68 unreadable ones dropped); 1,777 care-of lines dropped                                                                                                                                     |
| Indexable | 5,821 establishment pages; 668 indexable listing pages of 1,761                                                                                                                                                                                                                                                                                                                                   |
| Places    | 15 counties, 357 municipalities                                                                                                                                                                                                                                                                                                                                                                   |

**Re-measured (files of 30 November 2026, #222).** 6,068 establishments kept (5,823 before): 364
dental clinics named as dental clinics are (`Oris Dental`, `Tannhuset`, `Tannklinik`; Lillehammer
lists 10 dental units instead of 6), and 119 units are left out: 70 kitchens, canteens and meal
services, 15 allocation, service and training offices (the emergency network operator among
them), 27 units of the prison health service and 7 patient hotels. The second run that misses
them removes their pages, which the 1% breaker blocks: approve it.

**Re-measured (files of 1 December 2026, #281).** 6,025 establishments kept (6,067 before).
Three change kind, to emergency clinic: Oslo universitetssykehus HF Oslo legevakt (was a
hospital), Kongsvinger kommune Glåmdal interkommunal legeakt and Harstad kommune - Akutten (were
GP offices). 42 units are left out: 10 by name (Finnmarkssykehuset's three administrative units,
two AMK centres, two research units, Noklus, Skien's legevakt car and Stavanger's on-call service
for its nursing homes, both listed as legevakter) and 32 more as auxiliary units (head offices, a
health trust's staff and support units, office services, canteens, allocation teams, IT, a
laboratory). Hospitals fall from 182 to 168, emergency clinics rise from 107 to 108 (three more,
two less). The second run unpublishes 42 of 6,065 indexable pages (0.69%).

**Legevakter against the national register.** NKLM's list of legevakter
(`Oversikt over legevakter i Norge`, Nasjonalt legevaktregister, 166 on 1 January 2026; no
licence is stated, so it is read to measure and never imported; a request for its terms is in
[`data-requests/no-nklm.md`](./data-requests/no-nklm.md)) against the register's files:
89 of the 166 have a legevakt page in one of their host municipalities (87 before #281). Of the
77 left, 57 have no establishment of their own in the register: the host municipality runs the
legevakt from its GP office, which is listed as a GP office (`Ål kommune legekontoret`,
Helsetunvegen 17, is Hallingdal legevakt's address), or from a hospital. The other 20 exist in
the register only as doctors' sole proprietorships named after a legevakt (`Røros legevakt`,
owned by an `ENK`), which name a person and are never listed. Neither can be told from the
register without listing GP offices or people as legevakter.

### Local development

```sh
bun run etl:places --country no --source-dir packages/etl/fixtures/no   # synthetic places
bun run etl:no --source-dir packages/etl/fixtures/no --offline          # synthetic data
bun run --cwd packages/etl fixtures:no                                  # regenerate the fixtures
```

`packages/etl/fixtures/no` holds **synthetic** files in the sources' exact
formats (`underenheter.csv.gz` and `enheter.csv.gz` with the register's real
headers, every field quoted, an address of two lines; `adresser.zip` with
Kartverket's header and EPSG:4258 points; `fylkerkommuner.json`) for seven real
municipalities of five counties, generated deterministically by
`packages/etl/fixtures/generate-no.ts`: made-up establishments of every kind, a
pharmacy whose address is not in the file, a care-of line, a sole
proprietorship, a company named after a doctor, a practice named after its
dentists, a holding company, a practice without a care word, physiotherapy, a
bankrupt owner, a purchasing unit, a closed nursing home, a unit on Svalbard, a
municipal central kitchen, a dental chain's branch and a "Tannhuset" clinic, and
e-mails and mobile numbers (to check they are never stored), with filler rows
above the floors. Never commit real rows. `test/no-integration.test.ts` imports
them next to the French fixtures: France untouched both ways, names, kinds,
owners and nothing unneeded stored, placement and precision, county and
municipality listings, idempotence, a dry run, an unreadable file failing the
run, a missing address file failing it too, absences after two runs, objections,
the breaker and `--approve`.

## Ireland

`etl:ie` builds Ireland's directory (`/ie`, in English) from the Pharmaceutical
Society of Ireland's register of pharmacies, HIQA's register of designated
centres for older people and the HSE's Health Atlas layers on GeoHive (issue
#171, [ADR 0002](./adr/0002-multi-country.md#ireland-ie)). Everything above
about roles, ownership, the outbox and `--approve` applies, and the per-list
behaviour is Switzerland's; this section says what differs.

```sh
bun run etl:places --country ie          # once (etl:ie does it on its first run), then after a census
bun run etl:ie                           # weekly
bun run etl:ie --sources psi,hiqa        # some lists only (`--sources -hse-health-centres` leaves one out)
bun run etl:ie --dry-run                 # everything, then roll back
bun run etl:ie --approve=<run_id>        # accept what a blocked run reported
```

An Irish page is a **facility, never a person**: a retail pharmacy business, a
nursing home, a hospital or a health centre. No health professional is listed:
the registers of doctors, nurses, pharmacists and dentists cannot be downloaded
or republished ([`docs/data-requests/ie.md`](./data-requests/ie.md)), and what
the lists say of people is never read into a row (below). The written
legitimate-interest assessment is
[`docs/legal/legitimate-interest-ie.md`](./legal/legitimate-interest-ie.md).

### Sources

Verified on 27 November 2026 on each publisher's own terms: the PSI workbook's
"Terms & Conditions of Use" sheet and its [Terms of Use](https://www.psi.ie/terms-use),
HIQA's [disclaimer](https://www.hiqa.ie/disclaimer), each GeoHive item's
`licenseInfo`. Every credit is printed on the pages built from the list and on
the data sources page (`/ie/data`), and kept in `ireland.registries`
(`packages/core/src/country/ie.ts`).

| List (`--sources`)   | Distribution                                                                                                                                   | Terms and credit                                                                                                                                                                                                                                                                                                         | Format, rows (27 November 2026)                      |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| `psi`                | [Register of Pharmacies](https://www.psi.ie/information-and-resources/information-about-our-public-registers) (`Extract_of_Pharmacies_0.xlsx`) | PSI re-use conditions: free of charge in any format, source and copyright acknowledged, accurate, not misleading, not "for the principal purpose of advertising or promoting a particular product or service". `Source: Pharmaceutical Society of Ireland, Register of Pharmacies. © Pharmaceutical Society of Ireland.` | XLSX, monthly ("correct at: 02.11.2026"), 2,003 rows |
| `hiqa`               | [Register of designated centres for older people](https://www.hiqa.ie/areas-we-work/older-peoples-services) (`older_persons_register.csv`)     | HIQA's re-use terms, "subject to the latest PSI licence". `Source: Health Information and Quality Authority, register of designated centres for older people. © HIQA.`                                                                                                                                                   | CSV, live export, 548 rows                           |
| `hse-hospitals`      | [Hospitals – HSE Ireland](https://www.arcgis.com/home/item.html?id=feb34881088341bbbf80d86af6a4f333) (feature service, GeoJSON)                | CC BY 4.0. `Source: Health Service Executive, Health Atlas Ireland, Hospitals – HSE Ireland (March 2020), via GeoHive, CC BY 4.0.`                                                                                                                                                                                       | GeoJSON, a March 2020 snapshot, 132 features         |
| `hse-health-centres` | [Health Centres – HSE Ireland](https://www.arcgis.com/home/item.html?id=c2e825ef881b4e7daca59b0faa232b72)                                      | CC BY 4.0. `Source: Health Service Executive, Health Atlas Ireland, Health Centres – HSE Ireland (March 2020), via GeoHive, CC BY 4.0.`                                                                                                                                                                                  | GeoJSON, a March 2020 snapshot, 921 features         |

Each run reads the terms again: a PSI workbook whose terms sheet no longer
contains its re-use and advertising conditions, or a GeoHive item whose
`licenseInfo` no longer names CC BY 4.0, is left out of the run (exit code 3),
its pages kept, and says why in `stats.sourceErrors`. The PSI's "correct at"
date is the date the data page prints (`files.psi.lastModified`); HIQA's is its
export's `Last-Modified`; the HSE's layers say "March 2020" on every page they
build, because no later open list of the HSE's facilities was found (data.gov.ie
searched again on 1 December 2026; since late 2026 the layers also answer "Token
Required", so a run leaves them out and keeps their pages).

**The HSE snapshot's override list.** Known changes since March 2020 are
corrected by hand in `sources/ie/overrides.ts` (`IE_HSE_OVERRIDES`), each entry
with its reason and the public page that shows it: a facility listed twice or
closed is removed (Temple Street, listed under two names), a renamed one takes
its new name (CHI at Temple Street and Crumlin, UPMC's Aut Even, Whitfield and
Sports Surgery Clinic), a moved one its new address and point (Barrington's
Hospital, George's Quay → Bon Secours Hospital Limerick, Ballysimon, September
2025). A page keeps its key and its slug. The list is applied to a layer's rows
when the run reads it (`applyIeOverrides`), and to the stored pages when it
does not (`applyIeOverridesToPages` in `merge-ie.ts`, idempotent), so that a
correction holds either way. Append only, one entry per facility (#286).

**The PSI's advertising condition.** The register may not be used "for the
principal purpose of advertising or promoting a particular product or service".
Apercura is free, carries no advertising and sells no placement or ranking: it
lists every registered pharmacy the same way. A sponsored result, a paid
upgrade or an affiliate link on Irish pharmacy pages would breach the condition
([`docs/data-requests/ie.md`](./data-requests/ie.md#the-psis-and-hiqas-re-use-conditions)).

### Minimisation and what is left out

- PSI: hospital and hospice **pharmacy departments** are left out
  (`isHospitalPharmacy`, `skipped["hospital pharmacy"]`; 75 in November 2026):
  registered as retail pharmacy businesses, they dispense to the hospital's own
  patients ("Pharmacy Department, Beaumont Hospital", "Department of Pharmacy -
  University Hospital Limerick", "H.S.E. Pharmacy, St. Camillus Hospital", a
  trading name naming the hospital, hospice or infirmary). A pharmacy whose name
  says it is a hospital's department, or whose address line does ("The Galway
  Clinic, Pharmacy Department"), is one; a community pharmacy that only stands in
  a hospital ("St. James's Late Night Pharmacy, The Concourse, St. James's
  Hospital") or in the village of Hospital, Co. Limerick, is kept. The hospital
  itself has its page from the HSE's layer.
- PSI: `RPB Owner` (the company owning the pharmacy, at times a sole trader's
  name) is never read; the superintendent pharmacist is not in the extract. A
  trading name is shown as published (one in capitals is cased: 15 in November
  2026); it may carry a person's name, under the article 14 notice and the
  objection form.
- HIQA: never read are `Person_in_Charge` and its phone, `Management_Contacts`,
  the provider's address and phone, the registration conditions and dates; the
  Chief Inspector's notes are counted, not stored. The provider is shown ("Run
  by …") only when it is the HSE (112) or a company with a CRO number whose name
  names no member (399); 37 providers (individuals, partners "trading as",
  bodies "with A, B as members") are not stored. The CRO number decides and is
  not stored. Kept: the centre's phone, its maximum occupancy and the slug of its
  HIQA page (inspection reports).
- HSE: name, kind (`subcategory`), address and point only. The GP layer (names
  doctors) and the 2020 pharmacies layer (the PSI's register is current) are not
  read. Three health-centre rows that are not places of care (stores, civil
  registration, a Department of Social Protection office) and three repeats are
  left out.
- Eircodes are printed with the address and **never** used to place or locate a
  facility: the Eircode database is licensed, not open data. Comparing two
  lists' Eircodes to tell they are one facility is the only use.

### Identifiers and deduplication

One scheme per list (`IE_ID_SCHEMES`, `packages/core/src/slugs.ts`): `IE-PSI`
the PSI's registration number (`…-p10000612`), `IE-HIQA` HIQA's `Centre_ID`
(`…-n738`), `IE-HSE-HOSP` and `IE-HSE-HC` a nine-digit key derived from county,
normalised name and first address line (`…-h123456789`, `…-c123456789`): the
layers number their rows only.

An HSE hospital of kind Community, Continuing Care Service or Psycho-Geriatric
that is a HIQA centre (same Eircode, or same county and normalised name) is that
centre's page, credited to HIQA, and is not imported (41 in November 2026, all
by Eircode: 91 hospital pages remain). Without HIQA in a run, those hospitals
are not read and keep their pages, so a failed download never doubles a page.

Names: an HSE community hospital the layer names by its town only becomes "X
Community Hospital" (27), or takes its first address line when that line is the
hospital's name, never a street (9); a health centre named by a street or town
becomes "X Health Centre" (171); 47 health-centre names the layer double-encoded
("Ionad SlÃƒÂ¡inte") are repaired.

### Places and precision

`etl:places --country ie` (or the first `etl:ie`) imports:

- the four provinces as regions (grouping only, no listing);
- the 26 counties as departments (Tailte Éireann, Counties – National Statutory
  Boundaries – 2019 – Generalised 20m, CC BY 4.0; code `CO_ID`, name "County
  Cork", slug `cork`);
- the CSO's Census 2022 Built Up Areas as communes (867 towns, CC BY 4.0, code
  `BUA_CODE`, population; "Dublin city and suburbs" is named Dublin; a town the
  census names in Irish takes the English name of the gazetteer's point of
  that Irish name inside it, as the pages are in English: `Béal An Mhuirthead`
  is Belmullet, `An Clochán Liath` Dunglow, its Irish name another name of the
  town, #358), each
  town's point computed in PostGIS (`ST_PointOnSurface`: a centroid falls outside
  about a hundred concave or coastal towns) and its county by the largest
  overlap;
- into `directory.place_lookup` (migration `0031_ie_market`), each county's and
  town's boundary and a town's other names: the localities of Tailte Éireann's
  Centres of Population gazetteer whose point lies inside it, with their Irish
  names (Tallaght → Dublin, Dungloe → An Clochán Liath), and about 24 documented
  by hand in `IE_MANUAL_ALIASES` (`packages/etl/src/sources/ie/places.ts`) for
  suburbs and spellings the gazetteer lacks.

Facilities are placed by what their list writes, never by Eircode:

- PSI and HIQA rows by their county (`Co. Cork`, `Dublin 15`) and town (the PSI's
  `Town`, else a street line; HIQA's address parts from the end), compared
  without accents, apostrophes or spaces, `saint` as `st`, a trailing "City",
  "Town", "West"… dropped as a second try. Else a town of that name in another
  county, when it is the only one in Ireland and reaches into the county the list
  names (Athlone, Limerick). Else the county itself: the site is placed in the
  county, unlocated, and shows in the county's listing. Located at the town's
  point (`city` precision: no map pin, distances approximate).
- HSE rows at their layer's point (`address` precision, map pin), placed in the
  town whose boundary holds it, else in the town their address names within the
  county that holds the point, else in that county.

### Guards

Per list: quarantine within 1% or two lines (never approvable), a floor of lines
and facilities at about a tenth of the real list (never approvable), and the
change since the last successful run that read it: at most 10% or 5 facilities,
25% of bytes (approvable). Then 99% of the sites placed, 85% of them in a census
town rather than only in their county (approvable; 93.9% in November 2026), and
the circuit breakers on Ireland's own pages as everywhere.

### Schedule and monitoring

The scheduler runs `etl:ie` every Thursday at 20:30 UTC (`docker/crontab`),
when no other import runs; `ETL_IE_SCHEDULE_ARGS` narrows it. Exit codes as for
Switzerland (3: imported without a list that could not be fetched or read, or
whose terms or licence changed). Unchanged lists are skipped, so the HSE's
layers are read once and then only checked. Environment: `ETL_IE_SOURCES` (the
lists by default), `ETL_IE_<ID>_URL` (`ETL_IE_PSI_URL`, `ETL_IE_HSE_HOSPITALS_URL`…),
`ETL_IE_COUNTIES_URL`, `ETL_IE_TOWNS_URL`, `ETL_IE_PLACENAMES_URL` (the places'
sources), `ETL_IE_SOURCE_DIR` (like `--source-dir`).

### Measured run (files of 27 November 2026)

A dry run over the real files (`--source-dir`, places imported first): 3,556
facilities, 2,003 pharmacies, 548 nursing homes, 91 hospitals and 914 health
centres; 1,005 at the HSE's point, 2,449 at their town's, 102 unlocated in their
county. Pharmacies placed in a town: 1,967 of 2,003 (401 by another name of the
town, 4 in another county, 36 in their county only); nursing homes 482 of 548
(112 by another name, 3 in another county, 66 in their county only: city
addresses naming no town); health centres 798 of 914 in a town, 116 in their
county at their own point. 1,274 listing pages, 318 indexable. A second run
skips; a forced one changes nothing.

**Re-measured (files of 30 November 2026, #222).** 75 of the PSI's 2,003 rows are hospital or
hospice pharmacy departments and are left out (1,928 pharmacies); the second run that misses
them removes their pages, which the 1% breaker blocks: approve it.

### Local development

```sh
bun run --cwd packages/etl fixtures:ie                       # regenerate the synthetic fixtures
bun run etl:places --country ie --source-dir packages/etl/fixtures/ie
bun run etl:ie --source-dir packages/etl/fixtures/ie --offline
ETL_TEST_DATABASE_URL=… bun run --cwd packages/etl test     # includes test/ie-integration.test.ts
```

The fixtures (`packages/etl/fixtures/ie`) are synthetic: made-up facilities in
each list's exact format (the PSI's two sheets, with two hospital pharmacy
departments left out and a pharmacy on a hospital's concourse kept, HIQA's CSV
with invented people the tests check are never stored, the HSE's GeoJSON with
its swapped fields),
with the real counties' and census towns' codes and names but made-up
rectangular boundaries, and invented Eircodes of the right form.

## Finland

`etl:fi` builds Finland's directory (`/fi`) from the national Finnish Service
Catalogue, Suomi.fi-palvelutietovaranto (PTV), run by the Digital and Population
Data Services Agency (Digi- ja väestötietovirasto, DVV) (issue #173,
[ADR 0002](./adr/0002-multi-country.md#finland-fi)). Everything above about roles,
ownership, the outbox and `--approve` applies; this section says what differs.

```sh
bun run etl:places --country fi   # once (etl:fi does it on its first run), then each January
bun run etl:fi                    # weekly: a snapshot of the catalogue's health care, then the merge
bun run etl:fi --dry-run          # everything, then roll back
bun run etl:fi --approve=<run_id> --source-dir <dir>   # accept a blocked run, on the snapshot it kept
```

A Finnish page is a **public health service location** (palvelupaikka) of the
catalogue: a place where a wellbeing services county (hyvinvointialue), the City
of Helsinki, Åland, HUS or another public organiser gives health care, as it
describes it in PTV. The catalogue describes every public service of Finland
(schools, libraries, parks, offices…): the import takes its health care only. It
names no person on a service location, has **no community pharmacies** and almost
**no private clinics** (a private provider describes itself there rarely, and the
few that do are left out). No booking: see the ADR on Kanta and Act 784/2021,
which concerns booking only.

### Sources

Verified on 27 November 2026 on avoindata.suomi.fi (through its CKAN API), on the
catalogue's developer pages (kehittajille.suomi.fi) and on stat.fi. Their credits
are printed on every page and on the data sources page (`/fi/aineisto`) and kept in
`finland.registries` (`packages/core/src/country/fi.ts`).

| Source                                                                      | Distribution                                                                                                                                                                                                                                                                            | Licence, format, update                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Suomi.fi-palvelutietovaranto (DVV; avoindata dataset `palvelutietovaranto`) | the open API, version 11, without a key: `https://api.palvelutietovaranto.suomi.fi/api/v11` (`Service/serviceClass`, `Service/list`, `ServiceChannel/list`, `Organization/list`)                                                                                                        | **CC0 1.0** (the dataset's `license_id` `cc-zero-1.0`, "All PTV content is free to use via PTV Open API"; "Tietoja voi hakea PTV:n OUT-rajapinnan kautta ilman erillistä tunnistautumista tai käyttölupaa"); JSON, live (changes are in the API as soon as an organiser publishes them); no credit required, printed anyway: `Lähde: Suomi.fi-palvelutietovaranto, Digi- ja väestötietovirasto (CC0 1.0)` |
| Kuntapohjaiset tilastointialueet (Statistics Finland)                       | the geoserver's WFS layer `tilastointialueet:kunta4500k_{year}` as GeoJSON in EPSG:4326, and the classification server's correspondence tables `kunta_1_{year}0101#hyvinvointialue_1_{year}0101` and `kunta_1_{year}0101#maakunta_1_{year}0101` (`data.stat.fi/api/classifications/v2`) | **CC BY 4.0** (avoindata dataset `kuntapohjaiset-tilastointialueet`; Statistics Finland's terms of use: "give at least Statistics Finland as the source"); credit `Lähde: Tilastokeskus, kuntapohjaiset tilastointialueet 2026`; yearly, municipalities merge on 1 January; places import only                                                                                                            |

`ETL_FI_PTV_URL` overrides the API, `ETL_FI_PTV_CONCURRENCY` (1 to 8, default 4)
the requests at a time; `ETL_FI_PLACES_YEAR` picks the year of Statistics
Finland's files and `ETL_FI_PLACES_MUNICIPALITIES_URL`, `ETL_FI_PLACES_COUNTIES_URL`
and `ETL_FI_PLACES_REGIONS_URL` override each. Raise `FI_PLACES_YEAR`
(`packages/core/src/country/fi.ts`) with the places import each January: the run
prints the year it read.

**Version 12.** The catalogue's version 12 search API (OUT) is final in production
since November 2026 and needs an API key, which the user organisation orders free
of charge (its contact details required); versions 11 OUT and IN are switched off
in April 2027. The import reads version 11 until then: ordering a key and moving
the fetch to version 12 is a founder action (ROADMAP.md).

### The snapshot

The API has no bulk file. Each run takes a **snapshot** of the catalogue's health
care (`fetchPtvSnapshot`, `src/sources/fi/ptv.ts`) and writes it to `ptv.json` in
its work directory, the file the rest of the run reads, checksums and records, as
the other markets read a downloaded file:

1. the services of the health care class of the catalogue's service classification
   (`ptvserclass2`): the class query answers for one class at a time, so the run
   asks `P5` and each of `P5.1` to `P5.20` (`P5.21`, food safety, is not care), all
   their pages, and keeps the union of the ids;
2. those services' details, 100 a request (`Service/list`), keeping the ones that
   carry a health class, with their classes and linked channels;
3. the linked channels, 100 a request (`ServiceChannel/list`), keeping the service
   locations (`ServiceLocation`);
4. the organisations that describe those locations (`Organization/list`), for
   their names and types.

Four requests at a time, each retried five times (the API documents 503 answers
under load). The snapshot (format `apercura-ptv-snapshot/1`) is **trimmed** when
written: a location keeps its id, organisation, names, addresses, phone numbers,
linked services and publishing status; never its e-mail addresses, descriptions or
service hours. `--source-dir` reads a `ptv.json` instead (fixtures, a kept
snapshot).

### Identifiers

One scheme, `FI-PTV`: the location's service channel id, the catalogue's
permanent UUID, stored as 32 lower-case hexadecimal digits without its dashes. The
page URL ends with it
(`/fi/toimipiste/lapuan-sosiaali-ja-terveyskeskus-b18aa7f87eca4b97a8e8b438d2e29427`;
the reference `fi:b18aa7f8…`), and the page prints it in the catalogue's own form
(`b18aa7f8-7eca-4b97-a8e8-b438d2e29427`). One site per location, keyed by the same
id; a business id serves only to recognise an organiser (below).

### Kinds and fields

`parsePtv` keeps a location when it is published, in Finland, has a name, and
belongs to a **public organiser** (`isFiPublicOrganiser`): one of the 21
wellbeing services counties or the City of Helsinki by its business id
(`FI_ORGANISER_BUSINESS_IDS`), whatever type the catalogue gives it, else the
organisation types `Region`, `Municipality`, `RegionalOrganization` (the
counties, HUS), `State` and `SotePublic`; never `Company`, `Organization`
(associations) or `SotePrivate`, whose few locations may be named after their
owner. The business id matters because the catalogue types Keski-Suomen
hyvinvointialue (3221318-2) `Organization`, an association's type, while the
other twenty are `RegionalOrganization`: until #277 Central Finland had one page.
The snapshot keeps each organisation's `businessCode` for this; Vantaan ja
Keravan hyvinvointialue has none in the catalogue and is kept by its type.

A location's kind comes from `fiLocationKind` (`packages/core/src/taxonomy/fi.ts`),
with at least one linked health service. Child welfare (`Lastensuojelu`) is none,
although Helsinki files its children's homes and reception units under the
emergency class (`P5.5`):

1. none when one of its names (Finnish or Swedish) says it is no place of care the
   market lists: schools, pupil and student welfare and student health care
   (`opiskeluterveydenhoitajan vastaanotto`), day care, home care and home hospital
   teams, group homes and housing services, child welfare (children's homes,
   special care units, foster homes), social services and social welfare offices,
   offices and customer service points, Kela's points, transport, occupational
   health, supplies distribution (a university hospital, `yliopistollinen
   sairaala`, is no school);
2. else from its name, the most specific first: an emergency clinic (`paivystys`),
   a dental clinic (`hammashoitolat`), a maternity and child health clinic
   (`neuvolat`), mental health and substance abuse services, psychosis and mood
   disorder clinics included (`mielenterveys-ja-paihdepalvelut`), a laboratory or
   imaging unit (`laboratoriot-ja-kuvantaminen`, a sampling point `näytteenoton
   lähipalvelu` included), rehabilitation (`kuntoutus`, a family centre's therapy
   too: "Kallion perhekeskuksen fysioterapia"), a family centre (`neuvolat`), a
   hospital or one of its wards and outpatient clinics, a specialist's clinic
   included ("Kardiologian vastaanotto", "erikoislääkärin vastaanotto";
   `sairaalat`, grouped below), a health centre or sote centre (`terveysasemat`);
3. else a practice (`vastaanotto`, `mottagning`) is a health centre, but none where
   school and student health care (`P5.9`) is given (a college's health room), and
   a hospital's outpatient clinic at HUS, which gives specialised care only
   (`FI_SPECIALISED_CARE_BUSINESS_IDS`: "Aivovammavastaanotto, Paciuksenkatu");
4. else from the classes of its health services: `P5.5` emergency, `P5.10` dental,
   `P5.2` child health, `P5.4` examinations, `P5.6` specialised care, `P5.7` mental
   health, `P5.13` rehabilitation; never primary care (`P5.1`) alone, which the
   organisers also give home care, social services and supplies distribution.

**One page per hospital** (`groupHospitalUnits`, `src/sources/fi/hospitals.ts`,
issue #222). The catalogue describes a hospital ward by ward and clinic by
clinic: Tays Keskussairaala is 117 service locations ("Endokrinologian
poliklinikka, Tays Keskussairaala", "Kriisiosasto, Tays Keskussairaala"…) and
none for the hospital itself, so a city's hospital listing was a list of wards
(Tampere: 142) and the hospital could not be found under its name. Each location
of the hospital kind is put under the hospital its name names: after a comma or
a colon (the last such part; a university hospital's abbreviation only as the
last part, so "Psykoosityöryhmä, Tyks, Salo" stays Tyks's team in Salo), or
first, in the genitive, when the catalogue names that hospital in the nominative
elsewhere ("Lapin keskussairaalan äitiyspoliklinikka", "OYSin Dialyysiyksikkö",
which "Oulun yliopistollinen sairaala (OYS)" names). A hospital named `Sairaala`
and a name counts too ("Patologian osasto, Sairaala Nova", "Sairaala Novan
äidinmaitokeskus"): Central Finland's central hospital is described by its
units only, most of them naming no hospital (#277). A ward naming no hospital
("Kirurgian osasto 2") joins the one hospital at its street address, if exactly
one is there. One page per hospital name and municipality: the hospital's own
location when the catalogue has one (its id, address and phone), else, for two
units or more, the unit with the lowest id at the address most of its units
share, named after the hospital and without a phone (a ward's number is not the
hospital's); a lone unit keeps its own name. Every unit's health services are
the page's. The units grouped have no page of their own
(`skipped["hospital unit"]`). A page that takes a hospital's name keeps its key,
so its former URL redirects (308) to the new slug. Known limit: the page of a
hospital the catalogue does not describe takes a unit's id, so it changes if
that unit leaves the catalogue; wards and clinics naming no hospital and at no
hospital's address (health centre wards, municipal geriatric clinics) stay
pages of the hospital kind.

Left out, counted in `stats.sources.ptv.skipped`: other organisation types, no
kind, no address, abroad, unpublished, a hospital's units. The health services given at a location
are its qualifications (`source = 'palvelu'`, the catalogue's words), its
organiser too (`jarjestaja`). The phone is the first number the catalogue
publishes: often a county's booking or advice line shared by its health centres,
a public service number, kept. Names are the Finnish ones, else the Swedish; a
post office in capitals is re-cased (`LAPUA` → `Lapua`). The address prints its
post office (`99800 Ivalo`, `22100 Mariehamn`), not the municipality the page is
listed in (Inari, Maarianhamina), on the page, the cards, the search results and
in JSON-LD (migration `0049_own_town_lines`, as for Norway).

### Places and precision

Places (`directory.places`, `country = 'FI'`), from Statistics Finland, imported
once:

- **regions**: the 19 regions (maakunnat), Åland included (`06` Pirkanmaa), with
  no listing of their own (no migration);
- **departments**: the 21 wellbeing services counties, which organise public
  health care, the City of Helsinki (`90`, named `Helsinki`) and Åland (`91`), with
  listings (`/fi/terveysasemat/pirkanmaan-hyvinvointialue`);
- **communes**: the 308 municipalities (`837` Tampere), each at an interior point
  of its largest ring. Helsinki (`091`) is the only municipality of its
  department: like Paris, its city page is the department's
  (`/fi/terveysasemat/helsinki`).

A location is placed (`buildFiBatch` in `src/merge-fi.ts`) in the municipality
whose Statistics Finland code its address carries, and located at the catalogue's
own point (ETRS-TM35FIN, converted to WGS 84 in code with Krüger's series,
`src/sources/fi/tm35fin.ts`; address precision), else at its municipality's centre
(city precision, no map pin). A location whose municipality is unknown is left
out.

### Guards

Before the merge (`FI_LIMITS` in `src/guards.ts`):

- the snapshot is between 2 KB and 400 MB and is one (`apercura-ptv-snapshot/1`);
  otherwise the run **fails** (one source: the pages stay);
- at most 1% of the locations quarantined, at least 100 locations in the snapshot
  and 100 listed, a snapshot never older than the last one imported (never
  approvable);
- at most 15% more or fewer locations and 40% more or fewer bytes than the last
  successful run: otherwise **blocked** (approvable).

After placing: less than 98% of the locations placed in a municipality
(`fi.places`) or less than 80% at the catalogue's point (`fi.points`) blocks the
run (approvable). After the merge, the circuit breakers and the orphan check apply
to Finland's own pages only. An unchanged snapshot ends the run (`skipped`).

**Approval.** The catalogue is live: a second run would take another snapshot. A
blocked run therefore keeps its work directory and logs where: approve it on that
same file, `etl:fi --approve=<run_id> --source-dir <dir>`.

### Schedule and monitoring

The scheduler runs `etl:fi $ETL_FI_SCHEDULE_ARGS` every Thursday at 05:30 UTC, when
no other import runs (`docker/crontab`; one advisory lock for every import). Exit
codes: 1 failed (the catalogue could not be read), 2 blocked. Alert on both and on
the import age above 10 days.

```sql
-- Finland's last runs: status, the fetch, placement and totals.
SELECT id, status, finished_at, stats -> 'fetch' AS fetch, stats -> 'batch' AS batch,
	stats -> 'sources' -> 'ptv' -> 'skipped' AS skipped, stats -> 'totals' AS totals
FROM directory.etl_runs WHERE source = 'fi' ORDER BY id DESC LIMIT 5;
```

### Measured run (catalogue of 27 November 2026)

Laptop, local PostGIS, the places imported live, then a dry run on the snapshot
taken that day (the run quoted in the pull request):

|           |                                                                                                                                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fetch     | 305 requests, about 13 minutes at four at a time: 4,636 health services, 20,335 linked channels, 10,037 service locations, 591 organisations; a 24 MB snapshot                                             |
| Lines     | 10,037 locations: 3,753 listed, 0 quarantined; left out 2,033 of associations, 144 of companies, 4,102 without a kind (schools, home care, social services, offices…), 5 without an address                |
| Locations | sairaalat 916 · kuntoutus 569 · mielenterveys-ja-paihdepalvelut 563 · neuvolat 557 · terveysasemat 460 · hammashoitolat 350 · laboratoriot-ja-kuvantaminen 218 · paivystys 119                             |
| Sites     | 3,752 placed (1 in an unknown municipality): 3,703 at the catalogue's point (98.7%), 49 at their municipality's centre; 1,955 with a phone                                                                 |
| Indexable | 3,752 location pages; 496 indexable listing pages of 1,307                                                                                                                                                 |
| Places    | 19 regions (Åland included), 23 wellbeing services counties, Helsinki and Åland, 308 municipalities, every one located                                                                                     |
| Known gap | of the 2,104 locations whose name says health centre, hospital, dental clinic or neuvola among the catalogue's 38,182, 127 link no health-class service and are not read (some wards of Tyks, for example) |

**Hospitals re-measured (catalogue of 30 November 2026, #222).** 916 locations of the hospital
kind became 424 hospital pages: 474 wards and clinics are grouped under their hospital (Tampere's
142 "hospitals" are 9 now, Tays Keskussairaala one page with the 50 health services of its 117
units), 22 sampling points are laboratories, and the two university hospitals the school filter
dropped (Kuopion yliopistollinen sairaala, Oulun yliopistollinen sairaala) are listed again, with
two of OYS's emergency clinics. 3,288 locations in all (3,756 before, -12.5%, within the 15%
guard). The grouped units are removed by the second run that misses them, which the 1% breaker
blocks: approve it.

### Local development

```sh
bun run etl:fi --source-dir packages/etl/fixtures/fi --offline   # synthetic data
bun run --cwd packages/etl fixtures:fi                           # regenerate the fixtures
```

`packages/etl/fixtures/fi` holds a **synthetic** snapshot in the format `etl:fi`
writes (`ptv.json`) and Statistics Finland's three files in their exact formats
(`kunnat.geojson`, `kunta_hyvinvointialue.json`, `kunta_maakunta.json`: eight real
municipalities with their real codes, counties and regions, drawn as small squares
around their centres), generated by `packages/etl/fixtures/generate-fi.ts`:
made-up locations and organisations (ids from `e5e0…`), an e-mail address (to
check it is never stored), a booking line shared by 40 dental clinics, a location
without a point, a school, a library, a company's clinic, a location abroad, an
unpublished one, one in an unknown municipality and one without a name, three
units of the central hospital (after a comma, in the genitive, at its address)
and a hospital described by two units only. Never
commit real rows. The anchors the end-to-end tests use: Esimerkkilän keskussairaala
(Tampere, `…0001`), Esimerkkilän yhteispäivystys (`…0002`), Esimerkkilän
terveysasema 1 (Tampere, `…0100`), Esimerkkilän hammashoitola 1 (Turku, `…0200`),
Esimerkkipolun neuvola 1 (Oulu, `…0300`).

## Lithuania

`etl:lt` builds Lithuania's directory (`/lt`) from the licence register of health-care
institutions of the State Accreditation Service for Health Care Activities (issue #170,
[ADR 0002](./adr/0002-multi-country.md#lithuania-lt)). Everything above about roles, ownership,
the outbox and `--approve` applies; this section says what differs.

```sh
bun run etl:places --country lt   # once (about 120 MB of settlement boundaries), then yearly
bun run etl:lt                    # weekly (the register publishes daily)
bun run etl:lt --dry-run          # everything, then roll back
bun run etl:lt --approve=<run_id> # accept what a blocked run reported
```

A Lithuanian page is an **activity address** (veiklos adresas) of a licensed institution: a
hospital, a primary care centre, a medical centre, a dental clinic, a nursing service. Its name
is the institution's legal name as registered, its legal form abbreviated (`UAB`, `VšĮ`, `MB`,
`AB`, `BĮ`, `IĮ`); an institution with several addresses has a page per address. No health
worker and no pharmacy is listed.

### Sources

Verified on 27 November 2026 on each dataset's page on data.gov.lt. Both are under
**CC BY 4.0**; their attribution is printed on the data sources page (`/lt/duomenys`) and kept in
`lithuania.registries` (`packages/core/src/country/lt.ts`).

| Source                                                                                                         | Models read                                                                                                               | Format, update                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| VASPVT, "Sveikatos priežiūros įstaigų licencijų duomenys" (data.gov.lt dataset 1623)                           | `Istaiga`, `IstaigosVeiklosAdresas`, `Licencija`, `IstaigosPaslauga`, `PaslauguNustatymas`, `Paslauga`                    | CSV per model from the data store (`get.data.gov.lt/datasets/gov/vaspvt/licencijos/…`); "Atnaujinama: Kasdien" (daily); `IstaigosPaslauga` is 677,000 rows, 148 MB in full |
| VĮ Registrų centras, Address Register (datasets 1287 settlements, monthly; 1347 settlement boundaries, yearly) | every run: `Savivaldybe`, `Seniunija`, `GyvenamojiVietove`; the places import adds `Apskritis` and `GraGyvenamojiVietove` | CSV from the data store (`get.data.gov.lt/datasets/gov/rc/ar/…`)                                                                                                           |

`ETL_LT_VASPVT_URL` and `ETL_LT_ADDRESS_URL` override the two namespaces, `ETL_LT_DATASET_PAGE`
the page whose licence is checked; `--source-dir` (or `ETL_LT_SOURCE_DIR`) reads the files from a
directory instead (`vaspvt_<Model>.csv`, `ar_<Model>.csv`). Legal forms are read from
`Istaiga.teisine_forma` codes (and the name), so `TeisineForma` is not downloaded.

Every run first reads the dataset page (`https://data.gov.lt/datasets/1623/`) and refuses to
import unless it still names "Creative Commons Attribution 4.0". The health insurance fund's list
(VLK, dataset 1386) is not imported: [`docs/data-requests/lt.md`](./data-requests/lt.md) says why.

**Politeness.** data.gov.lt and its data store answer HTTP 429 to quick successive requests. The
import makes one request at a time, at least `ETL_LT_REQUEST_INTERVAL_MS` apart (20,000 by
default, never under 1,000), so a run spends about four minutes waiting. It retries only 429 and
5xx answers, honouring `Retry-After` and doubling its wait up to ten minutes, for at most
`ETL_LT_REQUEST_ATTEMPTS` attempts (6); any other error, a 404 among them, fails the run at
once and the pages stay. It names itself in its `User-Agent` and asks the data store for the
columns it reads only (`?select(…)`). Nothing tries to get around the limit.

### Joins and kinds

- A licence is **live** when it has no revocation date (`panaikinimo_data`) and its status
  (`busena`) is not `2`. The codes are read as `3` issued, `4` revoked and `2` suspended: the data
  store's model lists "Sustabdyta, Išduota, Panaikinta" without saying which code is which, so
  this mapping is an assumption, checked against the revocation dates (every `4` but three has
  one).
- The services of an address are the rows of `IstaigosPaslauga` of a live licence
  (`licenzija`) at that address (`veiklos_adresas`), each with its setting in
  `PaslauguNustatymas` (mode, group, level, type) and its name in `Paslauga`.
- The kind is `ltKindOfServices` (`packages/core/src/taxonomy/lt.ts`), once the public health
  services are set aside (mode `0` with no group: compulsory hygiene, first-aid and addiction
  training, pest control, whose names must not read as mental health care), the most specific
  first: acute or specialised inpatient services (mode `2`) make a hospital (`ligonines`), but
  resuscitation and intensive care alone do not (polyclinics and day surgery clinics hold its
  first level: Antakalnio poliklinika), nor nursing beds; family medicine a primary care centre
  (`seimos-medicina`); inpatient supportive treatment, nursing or palliative care nursing care
  (`slauga`: a nursing hospital, as Estonia lists them); dental or oral care a dental clinic
  (`odontologijos-klinikos`) when the address's only other medical services at the secondary or
  tertiary level are those a dental clinic holds (anaesthesia for sedation, maxillofacial
  surgery; prosthodontics, `Ortopedinė odontologija`, which the register files with the
  medical services, is dental); outpatient medical services at the secondary or tertiary level
  a medical centre (`medicinos-centrai`); then mental health (`psichikos-sveikatos-centrai`),
  other medical services (medical centre), laboratories (`laboratorijos`), nursing and
  midwifery (`slauga`), rehabilitation, physiotherapy and massage (`reabilitacija`) and
  optometrists (`optometrijos-kabinetai`). An address with no current licence, only a
  suspended one, or only services patients do not visit for care (public health services,
  ambulance services, a pharmacist's extended practice, tissue banks, biobanks), is left out
  and counted by reason in `stats.sources.vaspvt.skipped`.
- A school, a kindergarten or a sports facility is left out (`isSchoolOrSportsFacility`,
  `skipped["school or sports facility"]`): the register licenses the nurse, physiotherapist or
  doctor it employs for its own pupils or athletes (a kindergarten's nurse, a municipal sports
  centre's or a pool's kinesiotherapist). Read from the name: a kindergarten or gymnasium
  (`lopšelis`, `darželis`, `gimnazija`), a budget institution (legal form `950`) named a school
  (`mokykla`), a sports centre, club or school, a physical culture centre or a pool, unless its
  name also names care (`Alytaus medicininės reabilitacijos ir sporto centras`).
- Every licensed service of the address is stored as a qualification (`source = 'paslauga'`, the
  label as published), shown on the page.
- The name is the institution's (`Istaiga.ja_pavadinimas`), else, for an institution missing from
  `Istaiga` (722 pages in November 2026), its newest current licence's
  (`counters.namesFromLicence`); the legal form is abbreviated (`counters.namesAbbreviated`).

### Identifiers

One scheme, `LT-VASPVT`: the institution's number (`spi_id`) and the Address Register's permanent
code of the activity address (`adreso_id`), `5271-12679435`; an address without a code takes `v`
and the first eight hexadecimal digits of its GUID (`5271-v00141024`). The page URL ends with it
(`/lt/istaiga/uab-pavyzdine-klinika-5271-12679435`). Two rows of one institution at one address
code are one page, with the services of both (`counters.mergedDuplicates`).

### Minimisation and what is left out

- **Never read into a row, so never stored**: the legal entity code (`ja_kodas`), the seat
  addresses (`Istaiga.adresas`, `Licencija.ja_buveines_adresas`, a sole trader's home), the
  licence and order numbers and dates, the personal or public health flag.
- An individual enterprise (legal forms 810 to 812, or a name ending "individuali įmonė" or "IĮ")
  is often named after its owner, and so is a small partnership (MB): the page prints the name as
  registered (the institution's official name), the privacy notice gives the article 14
  information and an objection removes the page. An individual enterprise's premises number is
  left out of its street (`Pavyzdžio g. 5-207` → `Pavyzdžio g. 5`; `counters.individualEnterprises`,
  `counters.premisesDropped`).
- Quarantined lines keep the institution's number only, never a name.
- GDPR objections: the lines of a suppressed key are dropped while parsing, and the purge of
  #116/#118 runs in the merge, as in the other markets.

### Places and precision

Places (`directory.places`, `country = 'LT'`), from the Address Register, imported once:

- **regions**: the 10 counties (apskritys, code `adm_kodas`, `vilniaus-apskritis`), with listings
  of their own (migration `0032_lt_market`, as Italy's regions and Switzerland's cantons);
- **departments**: the 60 municipalities (savivaldybės, code `sav_kodas`, "Vilniaus miesto
  savivaldybė", `vilniaus-miesto-savivaldybe`);
- **communes**: the 20,880 current settlements (gyvenamosios vietovės, code `gyv_kodas`, the name
  in the nominative); a homonym inside one municipality carries its eldership
  ("Pavyzdžiai (Pavyzdžio sen.)", `pavyzdziai-pavyzdzio-sen`, then `-{code}` if the slug is still
  taken), unless it is the one town of that name. The eight cities that are a municipality of
  their own (Vilnius, Kaunas, Klaipėda, Šiauliai, Panevėžys, Alytus, Palanga, Neringa;
  `LT_CITY_MUNICIPALITIES`) are settlements like the others, but their page is the
  municipality's: migration `0032_lt_market` keeps their own listings answering and noindex.

A settlement's point is an interior point of the largest ring of its boundary (its centroid when
inside; `GraGyvenamojiVietove`, WKT in LKS-94, EPSG:3346, written northing first, so the axes are
flipped before PostGIS transforms it to WGS 84); 20 settlements have no boundary row and no
point. Municipalities and counties take the centre of their settlements.

VASPVT writes each activity address as free text, in two styles
("Klaipėdos apskr. Klaipėdos miesto sav. Klaipėdos m. Pavyzdžio g. 5" and
"Kauno m.sav., Kauno m., Pavyzdžio g. 5"). The import reads the municipality, the eldership and
the settlement (genitive with its type, `m.`, `mstl.`, `k.`, `vs.`, or a nominative name) and
places the page in that settlement (`counters.inSettlement`); a city filed under the wrong
municipality, or none, is found among the whole country's cities. A settlement that cannot be
told stays in the street text and the page is placed in its municipality
(`counters.inMunicipality`); one whose municipality cannot be told is quarantined. Every page is at its
settlement's point (`geo_source = 'centroid'`, `geo_precision = 'city'`, no map pin), or its
municipality's. VASPVT gives no postcode and no phone. The open address points of the register
(dataset 1351) are a 2021 snapshot: not used ([`docs/data-requests/lt.md`](./data-requests/lt.md)).

### Guards

Before the merge (`LT_LIMITS` in `src/guards.ts`):

- at most 2% of the activity addresses quarantined (`vaspvt.quarantine`), at least 1,000
  addresses read (`vaspvt.lines`) and 300 pages (`vaspvt.rows`), never approvable;
- at most 5% more or fewer pages (`vaspvt.pages`) and 15% more or fewer bytes (`vaspvt.size`)
  than the last successful run: otherwise **blocked** (exit code 2, approvable).

After staging: less than 97% of the pages placed in their settlement (`lt.places`) or located
at their place's point (`lt.points`) blocks the run (approvable).

One list: when the register cannot be fetched or read, or its page no longer names the licence,
the run **fails** (exit code 1) and the pages stay as they are. After the merge, the circuit
breakers and the orphan check apply to Lithuania's own pages only.

### Schedule and monitoring

The scheduler runs `etl:lt $ETL_LT_SCHEDULE_ARGS` every Tuesday at 03:30 UTC, an hour before
Poland's import (04:30 UTC),
(`30 3 * * 2 apercura etl:lt $ETL_LT_SCHEDULE_ARGS` in `docker/crontab`), outside the Monday
imports (one advisory lock for every import). The register changes daily, so most weeks import;
an unchanged set of files is skipped. Alert on exit codes 1 and 2 and on the import age (the
market query of [Austria's monitoring](#schedule-and-monitoring) covers `lt`); alert above 15
days.

```sql
-- Lithuania's last runs: status, kinds left out, placement and totals.
SELECT id, status, finished_at, stats -> 'sources' -> 'vaspvt' -> 'skipped' AS skipped,
	stats -> 'staged' AS staged, stats -> 'totals' AS totals
FROM directory.etl_runs WHERE source = 'lt' ORDER BY id DESC LIMIT 5;
```

### Measured run (files of 27 November 2026)

A dry run over the real files (`--source-dir`, places imported first, fresh database):
about 29 seconds, peak RSS 354 MB.

|               |                                                                                                                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Addresses     | 9,731 read: 6,208 pages, 3,193 without a current licence, 52 with a suspended licence only, 262 not a place of care, 15 merged into another page, 1 quarantined (unknown municipality) |
| Pages         | dental clinics 2,247 · medical centres 1,622 · nursing 776 · primary care 741 · rehabilitation 298 · hospitals 236 · mental health 151 · optometrists 99 · laboratories 38             |
| Names         | 1,412 legal forms abbreviated; 722 named from the newest current licence; 508 individual enterprises, 231 premises numbers left out                                                    |
| Sites         | 6,184 in their settlement, 24 in their municipality only; all at their place's point (city precision)                                                                                  |
| Listing pages | 1,807, 533 indexable (9 country, 85 county, 277 municipality, 162 settlement)                                                                                                          |
| Places        | 10 counties, 60 municipalities, 20,880 settlements (20 without a boundary, so without a point)                                                                                         |

**Kinds re-measured (files of 30 November 2026, #222).** Of 6,886 pages, 491 change: 290 dental
clinics filed as medical centres become dental clinics; 84 hospitals become primary care centres
(31, Antakalnio poliklinika among them), nursing care (39: nursing hospitals and primary care
centres with nursing beds) or medical centres (14: day surgery clinics); 116 are left out (81
public health bureaus and training providers, 35 schools, kindergartens and sports centres);
6,770 remain. The second run that misses the pages left out removes them, which the 1% breaker
blocks: approve it.

### Local development

```sh
bun run --cwd packages/etl fixtures:lt                       # regenerate the synthetic fixtures
bun run etl:lt --source-dir packages/etl/fixtures/lt --offline
ETL_TEST_DATABASE_URL=… bun run --cwd packages/etl test     # includes test/lt-integration.test.ts
```

The fixtures (`packages/etl/fixtures/lt`) are synthetic: made-up institutions ("Pavyzdys") in the
register's exact model formats, with invented legal entity codes and seat addresses the tests
check are never stored, a polyclinic with first-level resuscitation, a dental clinic with
anaesthesia and prosthodontics, a nursing hospital, a public health bureau, a sports centre and
a kindergarten (#222), and a few counties, municipalities, elderships and settlements with
simple boundaries. Never commit real rows.

## Slovenia

`etl:si` builds Slovenia's directory (`/si`, in Slovenian) from the health
insurer's daily lists of the doctors who can be chosen as a personal doctor
(issue #167, [ADR 0002](./adr/0002-multi-country.md#slovenia-si)). Everything
above about roles, ownership, the outbox and `--approve` applies, and the
per-list behaviour is Austria's; this section says what differs.

```sh
bun run etl:places --country si          # once (etl:si does it on its first run), then yearly
bun run etl:si --dry-run                 # everything, then roll back
bun run etl:si                           # weekly
bun run etl:si --sources sa,zob          # some lists only
bun run etl:si --approve=<run_id>        # accept what a blocked run reported
```

A Slovenian page is a **doctor**: a family doctor, a children's and school
doctor, a gynaecologist or a dentist, named as the insurer publishes them, with
each practice the lists give, at the locations where the insurer's workbook of
locations says the doctor works, with the location's phone, and whether the
doctor still takes new patients there. No other specialist is listed: the Medical Chamber's register
(Zdravniška zbornica Slovenije) forbids republication without permission and is
never read ([`docs/data-requests/si.md`](./data-requests/si.md)).

### Sources

Verified on 27 November 2026 on podatki.gov.si and on the insurer's page. The
dataset "Poimenski seznami zdravnikov, ki so lahko osebni zdravniki" of the
Zavod za zdravstveno zavarovanje Slovenije (ZZZS) is published under
"Priznanje avtorstva (CC BY 4.0)", with the conditions "Ni omejitev (navedba
vira)" and free of charge. The portal names an HTML page, not a file: the old
address (`zavarovanec.zzzs.si/wps/portal/portali/azos/ioz/ioz_izvajalci`)
redirects to the insurer's page on choosing a personal doctor, whose lists are
at `https://zavarovanec.zzzs.si/izbira-in-zamenjava-osebnega-zdravnika/seznami-zdravnikov/`.
That page links four XLSX workbooks, published every day at addresses that
change with each publication (download links with a `stdatoteke` id and a
`cHash`). Three name doctors and are read; the fourth, the additional practices
for adults without a personal doctor, names none and is not. Every credit is
printed on the pages built from the lists and on the data sources page
(`/si/podatki`), and kept in `slovenia.registries`
(`packages/core/src/country/si.ts`).

| List (`--sources`)      | Workbook                                                                                                                                           | Format, rows (27 November 2026)                                                                                             | Credit                                                                                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| General practice (`sa`) | Splošne ambulante, otroški in šolski dispanzerji                                                                                                   | XLSX, daily; 1,462 rows: family doctors (activities `302001`, `302068`, `302070`), children's and school doctors (`327009`) | `Vir: Zavod za zdravstveno zavarovanje Slovenije (ZZZS), Poimenski seznami zdravnikov, ki so lahko osebni zdravniki, CC BY 4.0`                         |
| Gynaecologists (`gin`)  | Dispanzerji za ženske                                                                                                                              | XLSX, daily; 362 rows (`306007`)                                                                                            | as above                                                                                                                                                |
| Dentists (`zob`)        | Zobozdravstvo za odrasle, mladino in študente                                                                                                      | XLSX, daily; 1,296 rows (`404101`, `404103`, `404105`)                                                                      | as above                                                                                                                                                |
| Places                  | the Register of Spatial Units (Register prostorskih enot, GURS) through its web feature service, `https://ipi.eprostor.gov.si/wfs-si-gurs-rpe/wfs` | GeoJSON, WGS 84, about 25 MB once: region and postal-area outlines, the other layers without geometry                       | `Vir: Geodetska uprava Republike Slovenije, Register prostorskih enot, stanje {date}` (GURS's terms: its name, the kind of data, the date of its state) |

Each sheet states the date of its data ("Stanje podatkov na dan: 26.11.2026",
or "Datum in čas priprave datoteke: 27.11.2026 ob 07.00"): the run records it
as the list's `lastModified`, and the pages print it with whether a doctor
takes new patients. ZZZS states that the providers report the doctors' data and
answer for its accuracy, and that the data are valid at the time the file was
prepared; the data page says so. A list's columns are found by their headers
(Šifra izvajalca, Naziv izvajalca, Ulica, Kraj, Šifra zdravnika, Priimek in ime
zdravnika, Šifra ZZZS dejavnosti, Zdravnik še sprejema zavarovane osebe): a
workbook without them is left out.

### ZZZS's workbook of the doctors' locations

ZZZS also publishes, at a stable address, a workbook of the personal doctors'
locations, `https://api.zzzs.si/lokacijeOC/LokacijeZdrDelavcevOC.xlsx`,
regenerated every day ("Datum in čas priprave: 03.12.2026 07:30:02", recorded
as the file's `lastModified`, key `si-zzzs-lok`). It is not on podatki.gov.si
and **no licence is stated** with it; ZZZS's site terms ask that the source be
named. Its re-use was requested from ZZZS on 3 December 2026
([`docs/data-requests/si.md`](./data-requests/si.md#where-the-doctors-work));
the owner decided to read it meanwhile (#372). Its credit names the insurer and
the file, never a licence: `Vir: Zavod za zdravstveno zavarovanje Slovenije
(ZZZS), Lokacije osebnih zdravnikov, stanje {date}`, on every Slovenian page
once an import has read it, on the privacy notice and on `/si/podatki`, whose
row says "No licence stated · re-use requested from ZZZS on 3 December 2026"
and links ZZZS's legal notices.

One sheet, one row per doctor, activity, contract and location, its columns
found by their headers: `Šifra ZZZS dejavnosti`, `RIZDDZ številka pogodbenega
izvajalca` (the lists' `Šifra izvajalca`), `RIZDDZ številka izbranega osebnega
zdravnika` (the lists' `Šifra zdravnika`), `RIZDDZ številka izvajalca` (whose
location it is, another provider's at times), `RIZDDZ številka lokacije
izvajalca` (`0` is the seat), `Ulica in hišna številka lokacije`, `Naselje
lokacije`, `Poštna številka in naziv pošte lokacije` and `Telefonska številka`.
It names no doctor. Never read: the activity's and the service's names, the
doctor's titles (`Znanstveni naziv`, `Strokovni naziv`).

A row of the lists (doctor, provider, activity) takes the workbook's locations
of the same doctor and activity under the same contract; when the provider
numbers differ, the location of the same doctor and activity at the very
address the list gives (its phone, then). It is practised at each of them (a
doctor who works at two locations has two practices); a row the workbook does
not know stays at the provider's seat the list gives. A practice is keyed by
its provider and its address as before, so a doctor at the seat keeps the
practice they had. Its phone is the one most of its rows' locations give (the
smallest on a tie), in E.164 (`toE164Si`; a cell that gives two numbers apart
with spaces gives its first; numbers of the `08` range are read). On
3 December 2026: 2,667 rows for 2,282 doctors, 2,494 of the lists' activities
(the others: a care home's practice `302002` and other activities of no list,
skipped); 2,354 of the lists' 3,124 rows matched, 722 of them practised away
from the seat, 57 at several locations; 770 rows of doctors the workbook does
not know kept their seat; 70 phones unreadable (an area code left out, a digit
too many), dropped.

`ETL_SI_PAGE_URL` overrides the insurer's page, `ETL_SI_LOCATIONS_URL` the
workbook of locations, `ETL_SI_PLACES_URL` the register's service. Every other candidate (the Medical Chamber's register, the
insurer's monthly lists of active doctors, the Ministry of Health's list of
pharmacies) and why it is not imported:
[`docs/data-requests/si.md`](./data-requests/si.md).

### Fetching

A run reads the insurer's page once (one GET), then downloads the three
workbooks and the workbook of locations one after the other with a pause of 2
seconds between them, with the
ETL's user agent (`apercura-etl (open data import; https://github.com/apercura-org/apercura)`),
once a week. The site's `robots.txt` has `Disallow: /*cHash`, a rule against
non-speaking URLs for search engines, and the download links carry a `cHash`:
the import fetches only the files the open data catalogue points to, through
the page it names, once a week, and asks ZZZS for a stable address and its
acknowledgement ([`docs/data-requests/si.md`](./data-requests/si.md#how-to-ask)).
When the page cannot be read, or no longer links one of the three lists, or
links one twice, nothing is guessed: the run fails (exit code 1) and every page
stays as it was. A workbook that cannot be downloaded is left out on its own.
Without the workbook of locations (`sourceErrors.lok`, exit code 3), the lists'
rows are at the seats the lists give: the pages of every doctor it had placed
elsewhere move back, and the circuit breaker stops that run for review. A run
without every list, or without the workbook, keeps the phone of a practice it
gives none (the rows that gave it may be in a list left out).

### Identifiers and deduplication

One scheme for the three lists, `SI-ZZZS`: the insurer's doctor number
(`Šifra zdravnika`, 1 to 8 digits), printed in the URL after `si`
(`/si/zdravnik/{ime-priimek}-si{number}`). Every row of one number, in any
list, is one doctor: one site per practice (the provider at its address, keyed
by the provider number `Šifra izvajalca`, which is never a page) and one
activity per practice and ZZZS activity, carrying the list's `DA` or `NE`. A
doctor is listed under the kind of most of their rows (`primarySiProfession`):
`druzinski-zdravnik` (`SI_FAMILY_DOCTOR`), `otroski-zdravnik`
(`SI_CHILDREN_DOCTOR`), `ginekolog` (`SI_GYNAECOLOGIST`) or `zobozdravnik`
(`SI_DENTIST`); every activity is shown on the page. In the files of
27 November 2026 no doctor number is in two lists.

Absences are scoped per list: a doctor is counted missing only when no list the
run read gives them and they have no practice from a list the run did not read;
missing twice in a row, the page is removed, as in France.

### Minimisation and what is left out

Read and stored: the doctor number; the name, split into first and last names
and capitalised (`KOLAR  MIRAN` → Miran Kolar: the lists join the family name
and the given name with two spaces); each practice's provider name, written
from the lists' capitals the Slovenian way (proper names capitalised as the
register's place names and the lists' doctors spell them, a person's inflected
name after a title too, `dr. Adolfa Drolca`, a public health centre's unit
after a dash, `ZD Ljubljana - Bežigrad`, and a bilingual name's Hungarian or
Italian half as that language writes it, `Egészségház Lendva`, #356; `d.o.o.`
in small letters, acronyms such as `ZD` or `UKC` kept), its street (the register's
spelling when the street is matched), postcode and post office; the ZZZS activity; whether the doctor still takes new patients, with
the list's date. Never read or stored: the ZZZS regional unit (Območna enota
izvajalca), the employment share (Obseg zaposlitve), the number of registered
patients and the capitation figures, the trainee flag (Specializant), the
general practice list's obligation to accept newborns. The lists have no
e-mail, phone, private address or gender, and none is derived. From the
workbook of locations: the location's street, settlement, postcode, post office
and phone, matched by the doctor's number; the phone is the location's (a
practice's line), shown with its practice.

Rows skipped on purpose (`stats.sources.{list}.skipped`): totals lines, and
rows whose activity is none of the eight above.

### Places and precision

Places (`directory.places`, `country = 'SI'`) come from GURS's register: the 12
statistical regions are departments (`/si/druzinski-zdravnik/osrednjeslovenska`),
with no listing above them; the 212 municipalities are communes of their
region. The register does not name a municipality's region: a municipality is
placed in the region holding most of its settlements, which gives the
Statistical Office's counts (27, 41, 12, 31, 4, 6, 21, 25, 18, 6, 13 and 8
municipalities, regions 1 to 12). Settlements (6,035), postal areas (466) and
streets (about 10,500) are no pages: they are one document, the locator, stored
in `directory.meta` (`si:locator`, about 2 MB) and written by
`etl:places --country si`.

The lists give no coordinates and no geocoder is called. A practice is placed
by the locator, best first: a register street of a settlement of its postal
area (in the settlement the workbook of locations names, when it names one), a
village named in its address (`ZADOBROVA 49 B`), the settlement of its postal
area the workbook names (`LAHOV GRABEN` under `3273 JURKLOŠTER`), the settlement
of its post office (`3212 VOJNIK`), else the settlement nearest its postal
area's centre. It is located at its street's or settlement's point (`city` precision,
`geo_source = 'centroid'`: no map pin, distances said to be approximate).

An address's town line is its post office (`3211 Škofja vas`), not the
municipality the practice is listed in (Celje). Migration `0033_si_market`
adds the post office (`sites.commune_label`) as `locality` to the site payload
of Slovenian pages only; no other market's payload, or its hash, changes.

### Guards

Per list (`SI_LIMITS` in `src/guards.ts`): the workbook between 2 KB and 20 MB
with its header row, at most 1% of its lines quarantined and a floor of rows
(general practice 500, gynaecologists 100, dentists 350, the workbook of
locations 900), never approvable: a broken file, not an unusual one. Then at most 5% more or fewer doctors and 15%
more or fewer bytes than the last successful run that read the list
(approvable). After staging, 98% of the practices placed in their municipality
(`si.places`, approvable), and the circuit breakers on Slovenia's own pages as
everywhere. A list left out keeps its rows (its doctors are neither updated nor
counted missing) and the command exits with code **3**.

### Schedule and monitoring

The scheduler runs `etl:si $ETL_SI_SCHEDULE_ARGS` every Wednesday at 05:30 UTC
(`docker/crontab`), a day no other import runs (one advisory lock for all);
exit codes as for Austria. The lists change every day, so a weekly run rarely
finds them unchanged; unchanged workbooks (same checksums) end the run.
`--force` reruns anyway, `--offline` sends no cache tags to the app, `--work-dir` keeps
the downloads, `--source-dir` (or `ETL_SI_SOURCE_DIR`) reads the three
workbooks (`zzzs-sa.xlsx`, `zzzs-gin.xlsx`, `zzzs-zob.xlsx`), the workbook of
locations (`zzzs-lokacije.xlsx`) and the register's layers from a directory; `ETL_SI_SOURCES` sets the default lists.
Rerun `etl:places --country si` once a year for the register's changes.

### Measured run (files of 26–27 November 2026)

A dry run, then a run, over the real files of 27 November 2026, places imported
first:

|               |                                                                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Doctors       | 2,881: 1,113 family doctors, 329 children's and school doctors, 329 gynaecologists, 1,110 dentists                                     |
| Rows          | 3,120; 1,113 say the doctor still takes new patients (general practice 177 of 1,462, gynaecologists 170 of 362, dentists 766 of 1,296) |
| Practices     | 792, all placed: 681 by a register street in the postal area, 109 by a village named in the address, 2 by the post office              |
| Listing pages | 280 indexable                                                                                                                          |
| Quarantined   | 0                                                                                                                                      |

### Local development

```sh
bun run --cwd packages/etl fixtures:si                       # regenerate the synthetic fixtures
bun run etl:places --country si --source-dir packages/etl/fixtures/si
bun run etl:si --source-dir packages/etl/fixtures/si --offline
ETL_TEST_DATABASE_URL=… bun run --cwd packages/etl test     # includes test/si-integration.test.ts
```

The fixtures (`packages/etl/fixtures/si`, generated by
`packages/etl/fixtures/generate-si.ts`) are synthetic: the three workbooks in
the insurer's exact layout and the register's layers as its service returns
them, with made-up doctors (doctor numbers from 90000, far above the real
lists'), providers and streets; the regions, municipalities and post offices
are the register's real names and codes, with made-up outlines. Never commit
real rows.

## Cyprus

`etl:cy` builds Cyprus's directory (`/cy`) from the Ministry of Health's open
lists on the national open data portal (data.gov.cy): the Pharmaceutical
Services' private pharmacies, the state hospitals and the state health centres
(issue #174, [ADR 0002](./adr/0002-multi-country.md#cyprus-cy)). Everything
above about roles, ownership, the outbox and `--approve` applies; this section
says what differs.

```sh
bun run etl:places --country cy   # once (etl:cy does it on its first run), then when the tables change
bun run etl:cy                    # monthly (the pharmacies' list is published yearly)
bun run etl:cy --dry-run          # everything, then roll back
bun run etl:cy --approve=<run_id> # accept what a blocked run reported
bun run etl:cy --sources farmakeia # one list only (farmakeia, nosokomeia, kentra)
```

A Cypriot page is a **facility**: a private pharmacy, a state hospital or a
state health centre. People are **never listed**: the pharmacies' list
identifies each pharmacy by its pharmacist, and those columns are never read.
The list a facility comes from is its kind; no field is read to tell one kind
from another.

### Sources

Verified on 27 November 2026 on each dataset page of data.gov.cy (its "Άδεια
Χρήσης" field) and on the files themselves.

| Source (`--sources` id)                                                                           | Distribution                                                                                                                                                                                                                                                                                                                            | Licence, format, update                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Κατάλογος Ιδιωτικών Φαρμακείων (Pharmaceutical Services, Ministry of Health) (`farmakeia`)        | `https://www.data.gov.cy/el/dataset/katalogos-idiotikon-farmakeion`, its CSV "Κατάλογος Ιδιωτικών Φαρμακείων 2024-2025.csv"                                                                                                                                                                                                             | **CC BY 4.0**; UTF-8 CSV with a byte order mark, 126 kB, 660 rows; edition "2024–2025", modified 25/10/2024, frequency yearly ("Ετήσια")                                                 |
| Κατάλογος Κρατικών Νοσοκομείων Κύπρου (Ministry of Health) (`nosokomeia`)                         | `https://www.data.gov.cy/el/dataset/katalogos-kratikon-nosokomeion-kyproy`, its CSV "Κατάλογος Νοσοκομείων Κύπρου_1.csv"                                                                                                                                                                                                                | **CC BY 4.0**; CSV, 1.7 kB, 8 hospitals with their points; released 13/03/2018, modified 01/07/2024, frequency irregular ("Ακανόνιστα")                                                  |
| Κατάλογος Κρατικών Κέντρων Υγείας Κύπρου (Ministry of Health) (`kentra`)                          | `https://www.data.gov.cy/el/dataset/katalogos-kratikon-kentron-ygeias-kyproy`, its CSV "Κέντρα Υγείας Κύπρου.csv"                                                                                                                                                                                                                       | **CC BY 4.0**; CSV, 2.3 kB, 35 health centres: name, telephone, fax, no address; released 13/03/2018, modified 01/07/2024, frequency irregular                                           |
| Ταχυδρομικοί Κώδικες ανά Δήμο, Κοινότητα και Επαρχία (Department of Postal Services, Cyprus Post) | `https://www.data.gov.cy/el/dataset/tahydromikoi-kodikes-ana-dimo-koinotita-kai-eparhia`, its workbook "ΤΚ_Δήμοι και Κοινότητες Vs LAU Codes - Αντιστοίχηση 2021.xlsx", sheet "Postal Codes Vs LAU2 Codes"                                                                                                                              | **CC BY 4.0**; XLSX, 240 kB, 1,117 postcodes, each with its municipality's or community's LAU code (CYSTAT's code), Greek and official Latin names and centre (2021); places import only |
| Απογραφή 2021: πληθυσμός κατά επαρχία, δήμο/κοινότητα και ενορία (Statistical Service, CYSTAT)    | `https://www.data.gov.cy/el/dataset/katoikies-noikokyria-idrymata-kai-plithysmos-poy-katagrafikan-kata-eparhia-dimokoinotita`, table 1891164G of CYSTAT's PxWeb database, read through its API (a POST asking for the total population, `"format": "json-stat2"`: `https://cystatdb.cystat.gov.cy/api/v1/el/8.CYSTAT-DB/…/1891164G.px`) | **CC BY 4.0**; JSON-stat 2.0, 28 kB, every municipality and community the 2021 census counted, with its population; updated 16/04/2025; places import only                               |

The Pharmaceutical Services' rota of pharmacies on duty (data.gov.cy, CC BY
4.0) is refreshed every hour by `etl:duty`, not by this import:
[On-duty pharmacies](#cyprus-cy-diimereyonta).

`ETL_CY_FARMAKEIA_URL`, `ETL_CY_NOSOKOMEIA_URL`, `ETL_CY_KENTRA_URL`,
`ETL_CY_CENSUS_URL` and `ETL_CY_POSTCODES_URL` override them. The files are
plain downloads: no login, CAPTCHA or rate limit stands in the way.

**Licences and attributions** (`cyprus.registries`, printed on the data sources
page and on the pages built from them): every source is **CC BY 4.0**, which
asks for the creator, the licence and a note of any change. The lists a page is
built from are credited "Κατάλογος Ιδιωτικών Φαρμακείων: Φαρμακευτικές
Υπηρεσίες, Υπουργείο Υγείας, CC BY 4.0· με αλλαγές της Apercura" (and likewise
for the two state lists), the places "Ταχυδρομικοί κώδικες ανά δήμο και
κοινότητα: Τμήμα Ταχυδρομικών Υπηρεσιών, CC BY 4.0" and "Δήμοι και κοινότητες:
Στατιστική Υπηρεσία Κύπρου, Απογραφή 2021, CC BY 4.0".

**Not used**: the Cyprus Medical Council's register of doctors (one HTML table
online, no licence stated); GESY's provider search (no open list); private
clinics, dentists, physiotherapists (no open list); the Department of Lands and
Surveys' address points (INSPIRE, CC BY 4.0, but covering about 4% of the
island). See [`data-requests/cy.md`](./data-requests/cy.md).

### Identifiers

One scheme per publisher (`CY_ID_SCHEMES`, `packages/core/src/slugs.ts`):

| Scheme    | URL key       | Key                                                                                                                                                     |
| --------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CY-FARM` | `f1197`       | a private pharmacy: the list's registration number (ΑΜ, column `S/N`)                                                                                   |
| `CY-MOH`  | `m3fa9c01b2e` | a state hospital or health centre: ten hexadecimal digits of a SHA-256 of its kind and its name's key (`stateKey`); neither list numbers its facilities |

The page URL ends with the key (`/cy/monada/farmakeio-ermou-51g-larnaka-f1197`,
the name transliterated as ELOT 743 writes it), the reference is `cy:f1197`.
A state facility the Ministry renames gets a new key, hence a new page; the old
one is removed after two runs without it (below).

### What is kept, and why

Columns are mapped by header name (English or Greek), and only the ones read
are mapped:

- **Pharmacies**: registration number, district, address, town or community,
  postcode, pharmacy telephone. **Never read**: the pharmacist's surname and
  first name and their house telephone number (personal data: their columns are
  not even mapped), nor the additional address line, which names nearby shops
  and, at times, people.
- **Hospitals**: name, address, telephone, latitude and longitude. Not read: the
  `Info_URL` web pages (the Ministry's former pages).
- **Health centres**: name and telephone (the first of a list such as
  `22347780; 22347188`). Not read: the fax.

The pharmacies' list names no pharmacy but by its pharmacist, so a pharmacy's
page is **named after its address**: "Φαρμακείο, {street}, {town}"
(`pharmacyName`), the street without a trailing part that repeats the town
(`Αχυρώνα 2, Αυγόρου` in Αυγόρου → `Αχυρώνα 2`). Minimisation:

- Two rows at one street and postcode (two pharmacists of one pharmacy) are one
  page, under the lower registration number (`skipped["same pharmacy"]`).
- A mobile number (`+3579…`), more often a person's than a pharmacy's, is not
  stored (`counters.mobilePhones`); nor a number shared by more than three
  pharmacies (`counters.sharedPhones`), nor one that is no Cypriot subscriber
  number (`counters.invalidPhones`).
- A row without a registration number, an address or a town is quarantined; its
  sample keeps the key only, never a name.
- No qualifications are stored. A state facility's page says it is the state's
  (the Ministry's lists); a pharmacy's prints its registration number.
- GDPR objections: the rows of a suppressed key are dropped while parsing
  (`stats.suppressedLines`), and the purge of #116/#118 runs in the merge, as in
  the other markets.

### Places and precision

Places (`directory.places`, `country = 'CY'`, `src/sources/cy/places.ts`),
imported once from the two tables:

- **departments**: the five districts of the areas the Government of the
  Republic controls, by CYSTAT's code (`1` Λευκωσία, `3` Αμμόχωστος, `4`
  Λάρνακα, `5` Λεμεσός, `6` Πάφος; `CY_DISTRICTS`), named "Επαρχία Λευκωσίας"
  and slugged `eparchia-lefkosias`;
- **communes**: every municipality and community the 2021 census counted, by
  its four-digit code (`1012` Στρόβολος), in the district its first digit names,
  with its census population, Cyprus Post's postcodes and centre, and its
  official Latin name as slug (`strovolos`, `agia-napa`; `-{code}` on a
  collision). A name keeps its first form (`Λατσιά ή Λακκιά` → `Λατσιά`).
- The census was taken in the areas the Government of the Republic of Cyprus
  controls: the municipalities and communities of the areas where it does not
  exercise effective control (all of Kyrenia's district, part of Nicosia's and
  most of Famagusta's) are not in it, so they have no place, and their
  postcodes are left out (`postcodesLeftOut`). No open source lists a facility
  there; the data page says so.
- No regions and no listing level for the twenty municipalities of the 2024
  local-government reform (ROADMAP.md).

A facility is **placed** (`placeFacility`) in its municipality or community:

1. by its **postcode** in Cyprus Post's table, which wins over the district a
   list names (a pharmacy of Mosfiloti, in Larnaca's district, is listed under
   Nicosia's);
2. else by an **alias** (`PLACE_ALIASES`) for the names a health centre gives
   that are not the census's: a quarter (Καϊμακλίου, Λινόπετρας), an ancient name
   (Ιδαλίου for Δάλι), a short name (Έγκωμης), a former hospital, a village of two
   parts (Πλατρών, Λευκάρων, Παναγιάς), a shared name (Κάμπου), Πύργου Τυλληρίας;
3. else by the **place its town or name names** in its district (the district
   the list writes, or the one its number's area code dials: `22` Nicosia, `23`
   Famagusta, `24` Larnaca, `25` Limassol, `26` Paphos), word stems compared
   without accents, inflection or spelling variants (`Κοφίνου` meets `Κόφινου`,
   `Ορμήδειας` meets `Ορμίδεια`, `Αγίας Νάπας` meets `Αγία Νάπα`), the longest
   name first, then the one named first (`Κάτω Πολεμίδια Λεμεσός` is in Κάτω
   Πολεμίδια, `Στρόβολος Λευκωσία` in Στρόβολος); a name that fits two places
   alike is left out rather than guessed;
4. else, for a hospital, at the unit of its district whose centre is nearest its
   point (within about 15 km).

A facility that cannot be placed is left out (`placement.unplaced`). It is
**located** at the point its list gives (the state hospitals: `geo_precision =
'address'`, `geo_source = 'source'`, a map pin), else at its municipality's or
community's centre (`'city'`, `'centroid'`, no pin): there is no open address
file for the island. The address prints the street, then the postcode and the
town as the list writes it for a pharmacy (`6023 Λάρνακα`, `8000 Κάτω Πάφος`),
the place's name for a state facility. No geocoder is called.

**Greek in the search** (migration `0034_cy_market.sql`): the search's
normalisers `directory.text_norm()` and `directory.name_norm()` kept Latin
letters and digits only, so every Greek name normalised to nothing. They now
write Greek in Latin letters first (`directory.greek_latin()`, as ELOT 743
transcribes it: `Λεμεσός` → `lemesos`), so a place or a facility is found
whether it is typed in Greek or in Latin letters; text without a Greek letter
normalises exactly as before, and the places' trigram index is rebuilt. The web
app's listing index does the same (`transliterateGreek`).

### Guards

On each list (`checkCySource`, `CY_LIMITS`): a file of 200 bytes to 20 MB;
quarantine within 2% of the lines; floors of lines and facilities read (60 and
50 pharmacies, 3 and 3 hospitals, 10 and 10 health centres; never approvable);
at most 20% more or fewer pharmacies and 40% more or fewer bytes than the last
successful run (50% and 50% for the hospitals, 30% and 50% for the health
centres; approvable: a new yearly edition of the pharmacies' list shows here
first). A list that cannot be fetched, read or fails a floor is left out of the
run and keeps its pages (exit code 3); the other lists are imported. After
placing (`checkCyPlaces`): 95% of the facilities in their municipality or
community (approvable). Then the breakers on Cyprus's own pages, as everywhere.

**Absences** (`CY_MISSING_RUNS`): a facility missing from its list twice in a
row is removed. The two state lists share a scheme, so absences are counted per
list (scheme and kind): a list left out never counts another's facilities
missing. A claimed page is kept and counted for review.

### Schedule and monitoring

The scheduler runs `etl:cy $ETL_CY_SCHEDULE_ARGS` on the 5th of every month at
22:30 UTC (`docker/crontab`), when no other import runs. The pharmacies' list is
published once a year and the state lists rarely change: an unchanged set of
files ends the run after its download (about 130 kB, `skipped`). Alert on exit
codes 1, 2 and 3, and on a new edition of the pharmacies' list (its URL names
the years: a new edition may come under a new file name, to set in
`ETL_CY_FARMAKEIA_URL` until the default follows).

```sql
-- Cyprus's last runs: status, lists left out, counters, placement and totals.
SELECT id, status, finished_at, stats -> 'sourceErrors' AS errors,
	stats -> 'sources' AS sources, stats -> 'batch' -> 'placement' AS placement,
	stats -> 'totals' AS totals
FROM directory.etl_runs WHERE source = 'cy' ORDER BY id DESC LIMIT 5;
```

### Measured run (files of 27 November 2026)

Laptop, local PostGIS 17, fresh database, the real files downloaded by the run:

|            |                                                                                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duration   | dry run about 3 s, downloads included                                                                                                                                                                   |
| Pharmacies | 660 lines, 658 listed (2 second rows of one pharmacy merged); none quarantined; no mobile, shared or unreadable number                                                                                  |
| Hospitals  | 8 lines, 8 listed, each at the list's point                                                                                                                                                             |
| Centres    | 35 lines, 33 placed: the centres of "Δευτεράς/ Ανθούπολης" and "Παλαιοχωρίου" name no single place and are left out                                                                                     |
| Kinds      | pharmacies 658 · hospitals 8 · health centres 33 (699)                                                                                                                                                  |
| Placement  | 650 placed by postcode, 49 by name, none by point; 8 at the list's point, 691 at their place's centre; all 699 with a phone                                                                             |
| Indexable  | 699 facility pages; 50 indexable listing pages of 150                                                                                                                                                   |
| Places     | 5 districts, 404 municipalities and communities counted by the census (403 with a centre: 1022 Συνοικισμός Ανθούπολης has no Cyprus Post row); 234 postcodes of units the census did not count left out |

### Local development

```sh
bun run etl:places --country cy --source-dir packages/etl/fixtures/cy   # synthetic places
bun run etl:cy --source-dir packages/etl/fixtures/cy --offline          # synthetic data
bun run --cwd packages/etl fixtures:cy                                  # regenerate the fixtures
```

`packages/etl/fixtures/cy` holds **synthetic** files in the sources' exact
formats (`farmakeia.csv` with the list's real header, a byte order mark and a
made-up pharmacist, house telephone and landmark on every row;
`nosokomeia.csv` with an address on two lines; `kentra-ygeias.csv`;
`apografi-2021.json`, the census table as the PxWeb API answers it;
`tk-lau.xlsx`, Cyprus Post's workbook) for seven real municipalities and
communities of the five districts and two units the census did not count,
generated deterministically by `packages/etl/fixtures/generate-cy.ts`: made-up
pharmacies, hospitals and health centres, a pharmacy listed twice, one with an
unknown postcode, one with a mobile number, a switchboard number shared by four,
one nowhere known, a row without a registration number and a centre naming no
place, with filler rows above the floors. Never commit real rows.
`test/cy-integration.test.ts` imports them next to the French fixtures: France
untouched both ways, naming by address and nothing of the pharmacist stored,
placement and precision, district and municipality listings, idempotence, a dry
run, an unreadable list left out, absences after two runs, objections.

## Latvia

`etl:lv` builds Latvia's directory (`/lv`, in Latvian) from three lists the national open data
portal publishes under CC0 1.0: the National Health Service's quarterly list of GPs and their
practices, the Ministry of the Interior's Information Centre's addresses of medical institutions
and the State Agency of Medicines' register of pharmacies, placed in the State Land Service's
address register (issue #166, [ADR 0002](./adr/0002-multi-country.md#latvia-lv)). Everything above
about roles, ownership, the outbox and `--approve` applies; this section says what differs.

```sh
bun run etl:places --country lv   # once (etl:lv does it on its first run), then yearly
bun run etl:lv                    # weekly (the GP list is quarterly, the pharmacies' register daily)
bun run etl:lv --sources pharmacies
bun run etl:lv --dry-run          # everything, then roll back
bun run etl:lv --approve=<run_id> # accept what a blocked run reported
```

A Latvian page is a **place of care**: a GP practice (a medical institution of the National
Health Service's list, naming its GPs), a hospital, a pharmacy or pharmacy branch. The GPs are
named because the NVD publishes them so that patients can choose a family doctor: the written
legitimate-interest assessment is [`legal/lia-latvia-gps.md`](./legal/lia-latvia-gps.md), the
article 14 notice is on `/lv/privatums`, and every page links the objection form. No other
person is listed: the Health Inspectorate's registers of practitioners and institutions are
lookups, all rights reserved.

### Sources

Verified on 27 November 2026 on data.gov.lv (CKAN `package_show`: licence `CC0-1.0`, or
`CC-BY-4.0` for the address register) and on each publisher's site.

| List (`--sources`)                          | Dataset and file                                                                                                                                                                                                                                                                          | Format, update                                                                                                                                | Credit                                                                                                                        |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| GP practices (`gp`)                         | NVD, [`gimenes-arsta-prakse-registreto-pacientu-skaits`](https://data.gov.lv/dati/lv/dataset/gimenes-arsta-prakse-registreto-pacientu-skaits): the newest quarter's resource (`2026_03 Ģimenes ārsta praksē reģistrēto pacientu skaits`, published 22 May 2026), with the addresses below | XLSX, 3 MB (one sheet `ĢĀ`, 1,188 lines); a resource per quarter, about two months after it ends                                              | `Avots: Nacionālais veselības dienests, data.gov.lv (CC0 1.0)`                                                                |
| Addresses and hospitals (`gp`, `hospitals`) | Iekšlietu ministrijas Informācijas centrs, [`vkcp-igis-arstniecibas-iestazu-adreses`](https://data.gov.lv/dati/lv/dataset/vkcp-igis-arstniecibas-iestazu-adreses) (`medicinasiestades.csv`, the single emergency contact centre's GIS, kept by the State Fire and Rescue Service)         | CSV, 126 KB, 473 lines with WGS 84 points and the address register's territories; one resource, of 7 March 2024 ("annual", not updated since) | `Avots: Iekšlietu ministrijas Informācijas centrs, data.gov.lv (CC0 1.0)`                                                     |
| Pharmacies (`pharmacies`)                   | Zāļu valsts aģentūra, [`farmaceitiskas-darbibas-uznemumu-registrs`](https://data.gov.lv/dati/lv/dataset/farmaceitiskas-darbibas-uznemumu-registrs) (`https://dati.zva.gov.lv/fdu-registrs/export/fdu_register.csv`)                                                                       | CSV, 790 KB, 1,034 licensed places with WGS 84 points; exported daily                                                                         | `Avots: Zāļu valsts aģentūra, data.gov.lv (CC0 1.0)`                                                                          |
| Places                                      | Valsts zemes dienests, [`varis-atvertie-dati`](https://data.gov.lv/dati/lv/dataset/varis-atvertie-dati): `aw_novads.csv`, `aw_pilseta.csv`, `aw_pagasts.csv`, `aw_vietu_centroidi.csv`                                                                                                    | CSV, 1 MB in all; daily; places import only                                                                                                   | `Izmantoti Valsts adrešu reģistra informācijas sistēmas dati (Valsts zemes dienests, CC BY 4.0), apvienoti ar citiem avotiem` |

Each run reads every list's current file from its dataset and refuses a dataset no longer under
CC0 1.0, so a changed licence stops the list before anything is imported
(`src/sources/lv/portal.ts`). `ETL_LV_NVD_URL`, `ETL_LV_VKCP_URL` and `ETL_LV_ZVA_URL` read one
file from a fixed address instead (no licence check: check it by hand), `ETL_LV_PORTAL_URL`
changes the portal.

**Licences and credits** (`latvia.registries`, printed on every page and on `/lv/dati`): CC0 1.0
asks for no credit, and the three lists are credited anyway. The address register is CC BY 4.0
under [VZD's terms](https://www.vzd.gov.lv/lv/par-datu-izmantosanas-noteikumiem): name the
source ("Izmantoti Valsts adrešu reģistra informācijas sistēmas dati" is VZD's own example), link
the licence, and say what was changed; the credit says the data were combined with other
sources, and the data page says how (the places matched to the register's territories).

**Not used**: the NVD's lists of GPs by territory and of contracted institutions on vmnvd.gov.lv
(all rights reserved), the Health Inspectorate's registers (lookups), the NVD's statistics by
institution (no addresses): [`data-requests/lv.md`](./data-requests/lv.md).

### Identifiers

One scheme per list, so a list left out keeps its rows (`LV_ID_SCHEMES`,
`packages/core/src/slugs.ts`), whose letter names it in the URL:

| Scheme    | Key                                                                                                                         | URL                                                          |
| --------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `LV-GP`   | the medical institution's code in the Register of Medical Institutions (nine digits, leading zeros kept)                    | `/lv/iestade/ilzes-paraugas-gimenes-arsta-prakse-g010000006` |
| `LV-SLIM` | the Ministry of the Interior's id of the hospital's line (a branch is a line of its own; 18 lines have no institution code) | `/lv/iestade/paraugu-regionala-slimnica-s9004`               |
| `LV-APT`  | the State Agency of Medicines' number of the place (`object_initial_id`, kept through licence renewals)                     | `/lv/iestade/paraugu-aptieka-1-a900001`                      |

An institution whose GPs work at a hospital is a GP practice (`LV-GP`) and a hospital (`LV-SLIM`):
two lists, two pages. A GP practice has one site per distinct address of its institution in the
Ministry's list (35 practices have several in March 2026), source `lv-nvd-gp`, keyed by the
Ministry's line id, an activity `{code}@{line}` each; a hospital's and a pharmacy's site is its
own line (`lv-vkcp`, `lv-zva`).

### Minimisation and what is left out

- **GP practices**: read from the NVD's workbook are the institution's code and name, the GP's
  family name and first name, and the status. **Never read into a row, so never stored**: the
  GP's identifier and the patient counts by age group (`src/sources/lv/nvd.ts`). Only registered
  GPs count (`Reģistrēts`); the `Pasīvi reģistrēts` lines are totals of the patients whose GP
  left (5), three GPs are registered without an institution (between practices). A practice is
  listed only when the Ministry's list gives an address for its code (`skipped.noAddress`: 804
  practices with 876 GPs in March 2026, said on the GP listings and on `/lv/dati`); its GPs are
  `gimenes_arsts` qualifications (label: first and last name, sorted), shown under "Ģimenes
  ārsti". A GP who leaves a practice leaves its page at the next quarter.
- **Names**: the legal form is dropped at either end (`, SIA`, `Sabiedrība ar ierobežotu
atbildību …`, `IK`, `PSIA`…), and so is a sole trader's legal name after a comma (`Rīgas
pilsētas … individuālais uzņēmums`), which names a person; a name in capitals is cased the
  Latvian way, words of three letters kept (`src/sources/lv/names.ts`). A pharmacy's name drops
  its owner, written first in the register (`SIA "Paraugu aptiekas" Paraugu aptieka 12`), even in
  the genitive or as a sole trader's legal name; a branch named only after its owner keeps the
  owner's brand (`Paraugs aptiekas filiāle "Ance"`).
- **Hospitals**: every line of the Ministry's list that is not a GP practice (hospitals, their
  branches, and the 18 lines without a kind: children's and psychiatric hospitals, the maternity
  home); left out as not open to patients: the prison hospital, the forensic medicine and the
  pathology centres (`skipped.notOpenToPatients`, 3).
- **Pharmacies**: general pharmacies (`object_type` 5) and branches (6) whose licence is in force
  (`lic_status` 4, not suspended); closed-type pharmacies of hospitals (31), wholesalers,
  manufacturers and brokers (177) and suspended licences (12) are left out. Read: number, name,
  owner (to drop it), type, licence status, address, postcode, phone and point. Never read: the
  manager, the responsible person, the e-mail and web addresses, the owner's company number and
  address, the conditions. A phone is stored only when at most three pharmacies publish it
  (`MAX_PLACES_PER_PHONE`); `aptieka` qualifications say pharmacy or branch.
- **GDPR objections**: the rows of a suppressed key are dropped while parsing
  (`stats.suppressedLines`), and the purge of #116/#118 runs in the merge. An objection on a GP
  practice removes the practice's page (all its GPs).

### Places and precision

Places (`directory.places`, `country = 'LV'`, coded by ATVK), from the address register,
imported once:

- **regions**: the five statistical regions (NUTS 3 since 2024: `LV00A` Rīgas reģions, `LV00B`
  Kurzeme, `LV00C` Vidzeme, `LV009` Zemgale, `LV005` Latgale), grouping only, no listing;
  each territory's region is `LV_DEPARTMENT_REGIONS` (`packages/core/src/country/lv.ts`), from
  the Central Statistical Bureau's classification; a territory missing from it stops the places
  import;
- **departments**: the seven state cities (`0001000` Rīga) and the 35 municipalities
  (`0054000` Valmieras novads) of the 2021 reform, as the register gives them on the day;
- **communes**: their 75 towns and 511 parishes (`0054010` Valmiera, `0048450` Mores pagasts),
  and each state city as a commune of its own department under the same code: like Paris, its
  city page is its department's. Villages (ciemi) are not places: a site in one is placed in its
  parish, the village kept in its address.

A site is placed (`placeSite`, `src/sources/lv/places.ts`) by its locality, the part of its address
after the street (`Ance, Ances pag., Ventspils nov.`, `Sigulda, Siguldas nov.`, `Rīga`): the
commune whose standard name (the register's `STD`) is the locality's longest ending; else the
commune whose centroid is nearest its point within 15 km (a 2024 address that names a
municipality of before a later merger: `Varakļāni, Varakļānu nov.`, `Kalnciems, Jelgavas nov.`);
else the municipality the locality names. Every site of the lists has a WGS 84 point: stored at
address precision (`geo_source = 'source'`); three pharmacies without one are at their commune's
centroid (`'city'`). No geocoder is called. The street and the locality are kept as the sources
write them (`address_line`, `address_complement`) and printed the Latvian way, street first and
postcode last.

### Guards

Per list (`checkLvSource`): quarantine within 1%; floors of lines and places (`gp` 300 and 60,
`hospitals` 20 and 15, `pharmacies` 200 and 150; never approvable); the NVD's quarter never older
than the last imported (never approvable); at most 10% more or fewer places and 30% more or fewer
bytes than the last successful run that read it (approvable). A list whose file cannot be
fetched, read or pass its floors is left out and keeps its places (not counted missing); the GP
practices need the addresses too, so an unreadable address file leaves out both `gp` and
`hospitals`; the run imports the others and exits `3`. After staging (`checkLvPlaces`): 98% of
the sites in a town, parish or state city and 98% located (approvable). Then the breakers on
Latvia's own pages, as everywhere.

**Absences** (`LV_MISSING_RUNS`): a place missing from its list in two runs in a row is removed;
a claimed page is kept and counted for review. An unchanged set of files skips the run, so a GP
practice goes at the second new quarter that leaves it out, a pharmacy within two weeks.

### Schedule and monitoring

The scheduler runs `etl:lv $ETL_LV_SCHEDULE_ARGS` every Saturday at 04:30 UTC (`docker/crontab`),
when no other import runs. Weekly, though the GP list is quarterly: the pharmacies' register
changes every day and a run on unchanged files ends after its download (4 MB). Alert on exit codes
1, 2 and 3, on a GP quarter more than six months old (`stats.sources.gp.edition`), and on the
Ministry's addresses, which have not changed since March 2024 (`files.vkcp.lastModified`): a new
resource there would list more practices.

```sql
-- Latvia's last runs: status, quarter, per-list counters, placement and totals.
SELECT id, status, finished_at, stats -> 'sourceErrors' AS errors,
	stats -> 'sources' -> 'gp' -> 'edition' AS quarter, stats -> 'staged' AS staged,
	stats -> 'totals' AS totals
FROM directory.etl_runs WHERE source = 'lv' ORDER BY id DESC LIMIT 5;
```

### Measured run (files of 27 November 2026)

Laptop, local PostGIS, fresh database, the real files downloaded by the run (`--dry-run`):

|           |                                                                                                                                                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Duration  | 7 s: places 2.3 s (download included), files 3.8 s, read models 0.2 s                                                                                                                                              |
| Lines     | gp 1,183 registered GPs at 1,098 institutions (293 with an address, 304 GPs named; 3 GPs without an institution), hospitals 69 (66 imported, 3 not open to patients), pharmacies 826 (814 with a licence in force) |
| Kinds     | GP practices 293 · hospitals 66 · pharmacies and branches 814 (1,173)                                                                                                                                              |
| Phones    | 802 sites with a number (pharmacies; the NVD's and the Ministry's lists give none); 11 pharmacies' numbers unreadable                                                                                              |
| Sites     | 1,216, all in a commune (1,214 by name, 2 by point); 1,213 at their address, 3 at their commune's centroid                                                                                                         |
| Indexable | 1,173 pages; 143 indexable listing pages of 512                                                                                                                                                                    |
| Places    | 5 regions, 42 state cities and municipalities, 593 communes (75 towns, 511 parishes, 7 state cities)                                                                                                               |

### Local development

```sh
bun run etl:places --country lv --source-dir packages/etl/fixtures/lv   # synthetic places
bun run etl:lv --source-dir packages/etl/fixtures/lv --offline          # synthetic data
bun run --cwd packages/etl fixtures:lv                                  # regenerate the fixtures
```

`packages/etl/fixtures/lv` holds **synthetic** files in the lists' exact formats
(`gimenes-arsti.xlsx` with its `ĢĀ` sheet and its totals lines, `medicinasiestades.csv`,
`fdu_register.csv` with its forty columns) and a subset of the address register's real
territories and centroids, generated deterministically by `packages/etl/fixtures/generate-lv.ts`:
made-up practices, GPs (Paraugs, Piemērs, Fiktīvs, Izdomāts…) and pharmacies, a practice with
three GPs at two addresses, GPs working at a hospital, a practice without an address, a practice
the NVD no longer lists, a sole trader's legal name, a municipality of before the reform, a prison
hospital, a pharmacy branch in a village, a chain's shared number, a closed pharmacy, a
wholesaler, a suspended licence, made-up GP identifiers, patient counts, managers and e-mails (to
check they are never stored), and filler rows above the floors. Never commit real rows.
`test/lv-integration.test.ts` imports them next to the French fixtures: France untouched both
ways, names, GPs, nothing unneeded stored, placement (standard names, a village's parish, a point),
read models without region listings, idempotence, a dry run, an unreadable address file leaving
out the GP practices and hospitals, absences, objections, the breaker and `--approve`.

## Sweden

`etl:se` builds Sweden's directory (`/se`, in Swedish) from the Swedish Medical
Products Agency's register of licensed pharmacies and Västra Götalandsregionen's
list of health centres (issue #175,
[ADR 0002](./adr/0002-multi-country.md#sweden-se)). Everything above about
roles, ownership, the outbox and `--approve` applies, and the per-list behaviour
is Ireland's; this section says what differs.

```sh
bun run etl:places --country se          # once (etl:se does it on its first run), then when SCB redraws a border
bun run etl:se                           # weekly
bun run etl:se --sources apotek          # one list only (`--sources -vardcentraler` leaves one out)
bun run etl:se --dry-run                 # everything, then roll back
bun run etl:se --approve=<run_id>        # accept what a blocked run reported
```

A Swedish page is a **facility, never a person**: a licensed community pharmacy
(öppenvårdsapotek) or a health centre (vårdcentral). Sweden has no open list of
hospitals, clinics or health professionals: HOSP, IVO's register of care
providers and the HSA directory behind 1177 are closed
([`docs/data-requests/se.md`](./data-requests/se.md)). Pharmacies are listed in
all 21 counties; **health centres only in Västra Götaland**, the one region found
to publish them under an open licence. The home and the data page say so.

### Sources

Verified on 27 November 2026 in each publisher's own DCAT catalogue
(harvested by dataportal.se) and on SCB's page. Every credit is printed on the
pages built from the list and on the data sources page (`/se/data`), and kept in
`sweden.registries` (`packages/core/src/country/se.ts`).

| List (`--sources`) | Distribution                                                                                                                                                               | Licence and credit                                                                                                                                                   | Format, rows (27 November 2026)               |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `apotek`           | Läkemedelsverket, [Apotek med tillstånd](https://www.lakemedelsverket.se/sv/handel-med-lakemedel/apotek/sok-apotek-som-har-tillstand): the search page's export, no filter | CC BY 4.0 ([distribution 37](https://catalog.lakemedelsverket.se/store/1/resource/37)). `Apotek med tillstånd: © Läkemedelsverket, CC BY 4.0; bearbetat av Apercura` | XLSX, updated daily, 1,451 rows               |
| `vardcentraler`    | Västra Götalandsregionen, [Vårdcentraler i Vårdval vårdcentral](https://vgregion.entryscape.net/store/7/resource/46) (`resource/47`, CSV)                                  | CC0 1.0 ([distribution 48](https://vgregion.entryscape.net/store/7/resource/48)). `Vårdcentraler: Västra Götalandsregionen, CC0 1.0`                                 | CSV, SWEREF 99 TM points, irregular, 215 rows |

Places come from SCB's [Digitala gränser](https://www.scb.se/hitta-statistik/regional-statistik-och-kartor/regionala-indelningar/digitala-granser/)
(CC0 1.0, credit `Län och kommuner: Källa: SCB, CC0 1.0`): the shape archive the
page links (`shape_svenska_*.zip`, read from the page each time, else the last
known address), with nested archives of the 290 municipalities and 21 counties.

Each run reads both lists' licences again from their DCAT records (asked as
JSON: EntryScape answers RDF/XML otherwise): a list whose `dct:license` is no
longer CC BY 4.0 (the pharmacies) or CC0 1.0 (the health centres) is left out
of the run (exit code 3), its pages kept, and says why in `stats.sourceErrors`.
The pharmacy export carries a second sheet, `Filter`: unless it says "Inget
filter aktivt", the file is a selection, not the register, and is left out too.
The export has no date of its own: the data page prints the run's day.

### Minimisation and what is left out

- Pharmacies: name, visiting address (without the P.O. box the list writes
  into some, `Follingbovägen 70 (Box 1193)`, #357), postcode, post town,
  municipality, licence case number and date, GLN, holder. The holder (a company) and its
  organisation number are printed only when the number is a legal person's
  (`isValidSeLegalPersonNumber`: third digit 2 or more, Luhn digit): a sole
  trader's organisation number is the trader's personal identity number. None
  was dropped in November 2026 (every holder is a company).
- Pharmacies whose name says "(stängt för allmänheten)", licensed but closed to
  the public (dose dispensing, care homes), are not listed and are counted (4).
- Only pharmacies a patient walks into are listed (#279). The register licenses
  every öppenvårdsapotek, also those that serve no one at their door, and has no
  field saying which (neither the export nor the search page's API,
  `/api/pharmacy/search`). `notWalkIn` (`sources/se/apotek.ts`) reads it from the
  name, then from the holder's organisation number for a company whose every
  licence is of one kind, and counts each reason in `skipped` (December 2026):
  - veterinary pharmacies (4): `VetApotek`, `Djurfarmacia`, Swevet;
  - dose-dispensing pharmacies (2): `Dosapoteket`, Apotekstjänst;
  - hospital pharmacies (6): `Sjukhusapotek(et)`, which serve the wards;
  - units that supply care (12): `Försörjningsenheten`, `Nationella enheten`,
    Medovia, ApoEx PV;
  - online pharmacies (13): `e-handel`, `E-apotek`, `Distansapoteket`, Apohem,
    Meds, Apotea's warehouses. They serve patients, but by post: a page has no
    way yet to say "online only", and in its municipality's listing, with the
    warehouse's address, it would send patients to a door that is not there.

  The rules never match a town (`Vetlanda`, `Djurås`, `Djursholm`) or a walk-in
  pharmacy in a hospital's entrance (`Kronans Apotek Huddinge Sjukhus`): the
  unit tests hold the register's real names. TLV counted 1,399 physical
  community pharmacies in September 2025, about 1,400 at the end of 2025.
- A GLN cell listing several numbers (6, one truncated) keys the page by the
  first valid one (GS1 check digit); the others are not stored.
- Health centres: name, HSA-id, operator (`foretag`: a company or Närhälsan, the
  region's own primary care), visiting address and point. Nothing about people
  is in either file; no phone, e-mail or website is published, so none is shown.

### Identifiers

One scheme per list (`SE_ID_SCHEMES`, `packages/core/src/slugs.ts`): `SE-GLN`
the pharmacy's GLN (`…-a7312446003969`), `SE-HSA` the health centre's HSA-id
(`SE2321000131-E000000007600`, written `…-v2321000131e000000007600` in the URL).
A pharmacy inside a health centre is two pages, one per list.

### Places and precision

`etl:places --country se` (or the first `etl:se`) imports the 21 counties as
departments (`SE_COUNTIES`, slugs keep "län": `stockholms-lan`) and the 290
municipalities as communes, each with its interior point computed from SCB's
simplified borders, and stores each municipality's boundary in
`directory.place_lookup` (migration `0031`). Gotland (`0980`), a county with one
municipality, has the county's page only, like Paris.

- A pharmacy is placed in the municipality its row names (`Kommun`, compared
  without case or spaces; the `Län` column's spellings vary, so the county comes
  from the municipality's code) and located at the municipality's point (`city`
  precision: no map pin, distances approximate). Its address prints its post
  town (`Ort`: `621 45 Visby`, `980 10 Vittangi`, `837 31 Järpen`), not the
  municipality (Gotland, Kiruna, Åre), on the page, the cards and in JSON-LD
  (migration `0049_own_town_lines`, as for Norway). Lantmäteriet's address points
  (Belägenhetsadress, CC BY 4.0) are ordered through Geotorget under extra terms:
  a follow-up ([`docs/data-requests/se.md`](./data-requests/se.md)).
- A health centre is located at its own point (`address` precision, map pin;
  `x` is the northing, `y` the easting, EPSG:3006) and placed in the Västra
  Götaland municipality whose boundary holds it, else the one its post town
  names, else the nearest within 10 km (Styrsö lies 7 km outside Göteborg's
  simplified border).

### Guards

Per list: quarantine within 1% or two lines (never approvable), a floor of lines
and facilities (1,000 pharmacies, 150 health centres; never approvable; the
fixtures read with `--source-dir` are exempt), and the change since the last
successful run that read it: at most 10% or 10 facilities, 25% of bytes
(approvable). Then the circuit breakers on Sweden's own pages as everywhere.

### Schedule and monitoring

The scheduler runs `etl:se` every Saturday at 05:30 UTC (`docker/crontab`), an
hour after Latvia's, when no other import runs; `ETL_SE_SCHEDULE_ARGS` narrows it. Exit codes as for
Ireland (3: imported without a list that could not be fetched or read, or whose
licence changed). Unchanged lists are skipped. Environment: `ETL_SE_SOURCES`
(the lists by default), `ETL_SE_APOTEK_URL`, `ETL_SE_VARDCENTRALER_URL`,
`ETL_SE_PLACES_URL`, `ETL_SE_PLACES_PAGE_URL`, `ETL_SE_SOURCE_DIR`
([configuration](./configuration.md)).

### Measured run (files of 27 November 2026)

A dry run on the real files: 21 counties and 290 municipalities, every one with
a point (311 boundaries stored). Pharmacies: 1,451 lines, 4 closed to the public
skipped, 1,447 listed, all placed by their municipality, none quarantined (one
postcode `999 999` not printed, one pharmacy without a street). Health centres:
215 lines, 215 listed: 200 placed by boundary, 8 by post town, 7 by the nearest
boundary. 1,662 facilities in all, 363 listing pages, 181 of them indexable.

Since #279 (register of 30 November 2026): 1,451 lines, 4 closed to the public
and 37 pharmacies nobody walks into skipped (13 online, 12 supplying care, 6
hospital, 4 veterinary, 2 dose-dispensing), 1,410 listed. The first re-import
unpublishes the 37 pages (2.23% of 1,662 indexable, above the 1% breaker, so
the release task approves up to 5% on the kept files); the second removes them.

### Local development

```sh
bun run --cwd packages/etl fixtures:se                                   # regenerate the synthetic fixtures
bun run etl:places --country se --source-dir packages/etl/fixtures/se    # synthetic places
bun run etl:se --source-dir packages/etl/fixtures/se --offline           # synthetic lists
ETL_TEST_DATABASE_URL=postgres://… bun run --cwd packages/etl test       # includes se-integration.test.ts
```

The fixtures are generated and fictional ("Exempelapoteket …", "Exempel
Vårdcentral …"), never real register data.

## Malta

`etl:mt` builds Malta's directory (`/mt`, in English) from the Medicines
Authority's register of licensed pharmacies in Malta and Gozo, which the
Authority publishes on the national open data portal, data.gov.mt (issue #176,
[ADR 0002](./adr/0002-multi-country.md#malta-mt)). Everything above about roles,
ownership, the outbox and `--approve` applies, and the run is Finland's: one
source, so a register that cannot be read fails the run; this section says what
differs.

```sh
bun run etl:places --country mt          # once (etl:mt does it on its first run), then if the localities change
bun run etl:mt                           # weekly
bun run etl:mt --dry-run                 # everything, then roll back
bun run etl:mt --approve=<run_id> --source-dir <dir>   # accept a blocked run, on the files it kept
```

A Maltese page is a **community pharmacy or reviewed public health centre, never a person**: the register names no
pharmacist, and no register of doctors, dentists or pharmacists is read
([`docs/data-requests/mt.md`](./data-requests/mt.md)). The written
legitimate-interest assessment is
[`docs/legal/legitimate-interest-mt.md`](./legal/legitimate-interest-mt.md).

The optional `--mapped-health-centres` flag includes the independently reviewed OSM
primary-care centres (#423), pinned to four object versions and checked against Primary
HealthCare's November service charter. The fields are from OSM only under ODbL 1.0;
missing fields stay missing. Their export is `/exports/mt-openstreetmap.csv`.
Restricted-role baseline: 241 indexable pharmacies. Dry run: 245 indexable facilities,
all four reviewed centres placed, no exceptional guard approval. The ordinary re-import
retained all 245 pages. Ordinary weekly imports preserve the separately identified mapped centres. Offline
runs with this flag also require `reviewed-osm-nodes.json`.

### Sources

Verified on 27 November 2026 on the national catalogue's records as the European
data portal harvests them from data.gov.mt (portal.data.gov.mt and most gov.mt
sites refused automated reads, behind a Cloudflare block that was not bypassed;
the API itself answers), and on the Planning Authority's WFS metadata. Every
credit is printed on every Maltese page and on the data sources page
(`/mt/data`), and kept in `malta.registries`
(`packages/core/src/country/mt.ts`).

| File                        | Distribution                                                                                                                                                                        | Terms and credit                                                                                                                                                                   | Format, rows (27 November 2026)                   |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `pharmacies.json`           | [Licensed Pharmacies in Malta and Gozo](https://data.europa.eu/data/datasets/0dfe65b7-626f-49ef-ab09-6a6ab8a4db72) (`https://data.gov.mt/Pharmacy/V1/Pharmacy`)                     | CC BY 4.0 (the distribution's licence). `Source: Medicines Authority, Licensed Pharmacies in Malta and Gozo (data.gov.mt), CC BY 4.0.`                                             | JSON (`{"value": [...]}`), 261 rows, 72,898 bytes |
| `catalogue.json`            | The dataset's record on [data.europa.eu](https://data.europa.eu/api/hub/search/datasets/0dfe65b7-626f-49ef-ab09-6a6ab8a4db72)                                                       | Read for its publisher, licence and `modified` date only                                                                                                                           | JSON, modified 2026-11-18                         |
| `mt-local-councils.geojson` | [Local Councils Units and Boundaries](https://data.europa.eu/data/datasets/f47bf292-c4d4-4a39-b2ff-86bc3f9d7e31) (Planning Authority, INSPIRE WFS `au:AdministrativeUnit`, GeoJSON) | CC BY 4.0; the service: "no conditions to access and use". `Source: Planning Authority, Local Councils Units and Boundaries, CC BY 4.0 (localities' points computed by Apercura).` | GeoJSON, 68 multipolygons, 4.6 MB                 |

The NSO's districts and localities and the Address Registrar's council names
(both CC BY 4.0, credited `Source: National Statistics Office, districts and
localities; Office of the Address Registrar, Local Councils of Malta; CC BY 4.0.`)
were read once into `MT_LOCALITIES`; nothing of theirs is fetched by a run. The
NSO's own LAU 2 boundary service is not used: its metadata says CC BY-NC-ND 4.0.

Each run reads the catalogue record again: a register whose publisher is no
longer the Medicines Authority, or whose distribution no longer carries CC BY 4.0,
fails the run (exit code 1), its pages kept, and says why in `stats.sourceErrors`.
The record's `modified` date is the register's edition, which the data page
prints and which never goes back. The Authority's website terms forbid
"reproduction or use for commercial or marketing purposes" of the website; the
import reads the dataset, whose licence is CC BY 4.0, and Apercura is free and
without advertising either way
([`docs/data-requests/mt.md`](./data-requests/mt.md#the-medicines-authoritys-website-terms)).

### Kinds and fields

- Listed: the register's types "Community Pharmacies" and "Community and Medical
  Oxygen Pharmacy" (`MT_COMMUNITY_TYPES`), as community pharmacies
  (`community-pharmacies`, a slug neither the UK nor Ireland uses).
- Left out, counted in `skipped`: 11 in-patient pharmacies, 6 of government
  entities, 2 medical-oxygen dispensaries and 1 parenteral-nutrition dispensary:
  none serves the public at a counter.
- Read: licence number (the key), type, name (line breaks and runs of spaces
  collapsed), address (a trailing comma dropped), locality, postcode
  (MaltaPost's `ABC 1234`, its Maltese letters written without marks), phone (the
  first of a list, `+356`) and point. Never read: the register's `ID` (a row
  number). The register names no pharmacist and no owner; a pharmacy's name may
  carry a person's name, under the article 14 notice and the objection form.

### Identifiers

One scheme, `MT-MA`: the digits of the licence number as the register writes it
(`DL 001` → `001`), printed `DL 001` on the page; a page URL ends with
`-dl001`. A row whose licence number cannot be read, or repeats another's, is
quarantined (its sample keeps the licence number only).

### Places and precision

`etl:places --country mt` (or the first `etl:mt`) imports:

- the NSO's two regions (Malta; Gozo and Comino) as regions, grouping only;
- its six districts as departments (`011` Southern Harbour District, slug
  `southern-harbour`; `026` Gozo and Comino District);
- the 68 localities (local councils) as communes, by their NSO code (`01101`
  Valletta), named as the NSO writes them in English with their Maltese letters
  (`Żebbuġ (Malta)`, `Rabat (Gozo)`), each one's point computed in PostGIS on its
  Planning Authority boundary (`ST_PointOnSurface`);
- into `directory.place_lookup` (no new migration), each locality's boundary and
  its other names: its Maltese council name and the parts of it people write
  (`Buġibba`, `Paceville`, `Victoria`).

A pharmacy is placed in the locality whose boundary holds its point, else in one
within 200 m of it (a point on the shore), else by the locality its register row
writes (`mtLocalityOfName`: `Ħal Luqa`, `Ir-Rabat, Għawdex`, `St. Paul’s Bay`),
else it is left out. It is located at the register's point (`address`
precision, map pin), else at its locality's point (`city` precision). Where the
point and the row's locality disagree (a pharmacy on a border, a postal locality
such as Swatar), the point wins; the run counts them.

### Guards

Quarantine within 2% (never approvable), at least 100 rows and 80 community
pharmacies (never approvable), a catalogue date never older than the last one
imported (never approvable), and at most 15% more or fewer pharmacies or 40%
more or fewer bytes than the last successful run (approvable). Then 98% of the
pharmacies placed and 90% at the register's own point (approvable), and the
circuit breakers on Malta's own pages as everywhere.

### Schedule and monitoring

The scheduler runs `etl:mt` every Friday at 05:30 UTC (`docker/crontab`), when no
other import runs; `ETL_MT_SCHEDULE_ARGS` adds flags. data.gov.mt can take half a
minute to answer its first request: the download waits and retries. Exit codes as
for Finland (1: the register or its record could not be read, or its publisher or
licence changed; 2: blocked, the files kept for `--approve` with `--source-dir`).
An unchanged register is skipped. Environment: `ETL_MT_PHARMACIES_URL`,
`ETL_MT_CATALOGUE_URL`, `ETL_MT_PLACES_URL` and `ETL_MT_SOURCE_DIR` (like
`--source-dir`).

### Measured run (register of 27 November 2026)

A dry run over the live API (places imported first): 261 rows, 241 community
pharmacies listed, 20 left out by type, none quarantined; 240 placed by their
point in a locality's boundary and 1 within 200 m of one (on the shore), none by
name and none left out; 5 whose point lies in another locality than the one
their row writes. All 241 at the register's point, all with a phone; one
postcode the register writes wrongly is dropped. 71 listing pages, 39 indexable.
The register took 28 seconds to answer. A second run skips; a forced one changes
nothing.

### Local development

```sh
bun run --cwd packages/etl fixtures:mt                       # regenerate the synthetic fixtures
bun run etl:places --country mt --source-dir packages/etl/fixtures/mt
bun run etl:mt --source-dir packages/etl/fixtures/mt --offline
ETL_TEST_DATABASE_URL=… bun run --cwd packages/etl test     # includes test/mt-integration.test.ts
```

The fixtures (`packages/etl/fixtures/mt`) are synthetic: made-up pharmacies in
the register's exact JSON form (`Example Valletta Pharmacy`, licences from
`DL 901`, invented phones), with the rows the import must skip or quarantine, a
catalogue record, and the real localities' codes with made-up rectangular
boundaries.

## Croatia

`etl:hr` builds Croatia's directory (`/hr`, in Croatian) from the health
insurer's lists of the doctors it contracts in primary care (issue #245) and of
the institutions it contracts for outpatient specialist care, home nursing and
laboratory diagnostics (#250, [ADR 0002](./adr/0002-multi-country.md)). Everything above about roles,
ownership, the outbox and `--approve` applies, and the per-list behaviour is
Slovenia's; this section says what differs.

```sh
bun run etl:places --country hr          # once (etl:hr does it on its first run), then yearly
bun run etl:hr --dry-run                 # everything, then roll back
bun run etl:hr                           # weekly
bun run etl:hr --sources opca,dent       # some lists only
bun run etl:hr --sources skzz,njega,lab  # the institutions only
bun run etl:hr --sources ljekarne,bolnice # the pharmacies and hospitals (.xls) only
bun run etl:hr --approve=<run_id>        # accept what a blocked run reported
```

A Croatian page is a **doctor** (a family doctor, a paediatrician, a
gynaecologist or a dentist, named as the insurer publishes them, at the practice
the list gives) or an **institution** of the insurer's other lists: a
polyclinic, a specialist's private practice, a health centre or a public health
institute of outpatient specialist care, a home physiotherapy or home nursing
provider, a primary-care laboratory, a pharmacy (or a pharmacy's depot) or a
hospital.

### Sources

Verified on 30 November 2026 on the insurer's page of contracted providers,
`https://hzzo.hr/zdravstvena-zastita/zdravstvena-zastita-pokrivena-obveznim-zdravstvenim-osiguranjem/ugovoreni`.
The Hrvatski zavod za zdravstveno osiguranje (HZZO) publishes about thirty
workbooks there, at addresses that change with each edition
(`web_opca_102026.xlsx`). Its _Otvorena dozvola za ponovnu uporabu informacija_
covers everything on its website and every dataset it authors: reuse, also
commercial, is free, with the credit "Sadrži informacije tijela javne vlasti u
skladu s Otvorenom dozvolom", the date and the address of the information, and
the changes marked. The pages print that credit with the list's date and the
page's address (`croatia.registries`, `packages/core/src/country/hr.ts`).

| List (`--sources`)          | Link on the page                                                                   | Format, rows (files of 3 November 2026)          |
| --------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------ |
| Family medicine (`opca`)    | Popis doktora ugovorenih u djelatnosti opće obiteljske medicine                    | XLSX; 2,275 rows, 2,169 named doctors, 106 teams |
| Pre-school children (`ped`) | Popis doktora ugovorenih u djelatnosti zdravstvene zaštite predškolske djece       | XLSX; 283 rows, 240 named doctors, 43 teams      |
| Women's health (`gin`)      | Popis doktora ugovorenih u djelatnosti zdravstvene zaštite žena                    | XLSX; 276 rows, 224 named doctors, 52 teams      |
| Dentistry (`dent`)          | Popis doktora ugovorenih u djelatnosti dentalne zdravstvene zaštite (polivalentne) | XLSX; 2,072 rows, 2,066 named doctors, 6 teams   |

The lists of institutions (#250), dated by their files (27 October, 12 and 3
November 2026):

| List (`--sources`)                  | Link on the page                                                                                 | Format, rows                                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Outpatient specialist care (`skzz`) | Ugovoreni sadržaji izvanbolničke specijalističko-konzilijarne zdravstvene zaštite s adresama – … | XLSX, three sheets (specialist care, MR/CT/ultrasound, home physiotherapy); 711 lines, 372 institutions |
| Home nursing (`njega`)              | Popis ugovorenih zdravstvenih njega u RH                                                         | XLSX; 591 rows (one per provider and municipality served), 177 providers, a total row per provider      |
| Primary-care laboratories (`lab`)   | Popis ugovorene laboratorijske dijagnostike na primarnoj razini zdravstvene zaštite              | XLSX; 120 rows, 120 laboratories                                                                        |

The pharmacies and hospitals (#251), published only as legacy Excel files (Excel
97–2003: BIFF8 in an OLE2 compound file), read by the import's own reader
(`packages/etl/src/lib/xls.ts`, no dependency):

| List (`--sources`)      | Link on the page               | Format, rows                                                                                            |
| ----------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Pharmacies (`ljekarne`) | Popis ugovorenih ljekarni u RH | `.xls` dated 28 September 2023; 1,360 lines: 1,007 pharmacy units, 129 pharmacies, 24 depots, 200 seats |
| Hospitals (`bolnice`)   | Adresar bolnica                | `.xls` dated 22 December 2025; 63 hospitals, clinics, special hospitals, health resorts and hospices    |

The page links the hospital directory under `inline-files/`, where the site
answers 404 (November 2026); a failed download whose address has `inline-files/`
is tried once more one folder up, where the file is, and the run logs it.

The places are GeoNames' (CC BY 4.0, "GeoNames, geonames.org"): its Croatian
extract (`https://download.geonames.org/export/dump/HR.zip`) and postal codes
(`https://download.geonames.org/export/zip/HR.zip`), about 1.5 MB together.
Zagreb's streets (#292) come from two more files, both under the Government's
Otvorena dozvola (`https://data.gov.hr/otvorena-dozvola`), credited with its
sentence, the day they were read and their address:

- the State Geodetic Administration's addresses (Državna geodetska uprava,
  INSPIRE download "Adrese",
  `https://geoportal.dgu.hr/services/atom/INSPIRE_Addresses_(AD).zip`, about
  90 MB, updated weekly): every house number with its point (ETRS89-LAEA), its
  street, its settlement and its post office (`PostalDescriptor`, 900 post
  offices), GML streamed from the archive (2.6 GB inflated, never held whole);
- the City of Zagreb's districts (data.zagreb.hr, "Gradske četvrti – prostorna
  jedinica mjesne samouprave za područje Grada Zagreba", a 250 kB shapefile in
  HTRS96/TM), whose seventeen polygons GeoNames names alike.

The register's web feature service, which needs an agreement, is not used.

### Fetching

The page is read once; the link of each list is found by the title written
before it in its item: a page that links a list twice fails the run rather than
guessing, and a list the page no longer links is left out of the run (exit code
3), the others imported. The workbooks are downloaded one after the
other, two seconds apart, with the import's identifying User-Agent, each
size-checked (2 kB to 20 MB) and checksummed. A list that cannot be fetched or
read is left out of the run and keeps its rows (exit code 3). The workbooks carry
no date of their own: a list is dated by its file's `Last-Modified`, recorded as
its `lastModified`; the month its address names (`_102026`) is kept as the
list's `edition` in the run's stats.

### Identifiers and deduplication

A doctor is keyed by the insurer's seven-digit code (`Šifra` of `DOKTOR`,
`HR-HZZO`), leading zeros kept (`0185671`); the page address ends with `hr` and
the code (`/hr/lijecnik/milan-buric-hr0185671`). A code appears in one list
only, once (November 2026), so a doctor's kind is their list's. A practice is
keyed by the code of its institution or concession (`DZ / Koncesionari`,
`Šifra`, nine digits) and a hash of its address: one site per practice, a health
centre's (`O.DZ …`, `Dom zdravlja …`) or a private practice's.

An institution is keyed by its code in its list (`Šifra ustanove/privatne
prakse`, nine digits, leading zeros kept), under one scheme per list, so a list
that cannot be read keeps its pages: `HR-HZZO-SKZZ` for outpatient specialist
care (the specialist and diagnostics sheets), `HR-HZZO-FIZIO` for its home
physiotherapy sheet, `HR-HZZO-NJEGA` for home nursing, `HR-HZZO-LAB` for the
laboratories. The page address ends with `hr`, the list's letter and the code
(`/hr/ustanova/poliklinika-primjer-hrs555100001`; `f`, `n`, `l` for the others),
which no doctor's key (`hr` and seven digits) matches. An institution is published
under `/hr/ustanova/`, a doctor under `/hr/lijecnik/`; a page under the other
segment answers a 308 to its own. All the rows of a code in a
list are one page: its kind is its first row's type (`pol` a polyclinic, `ppv`,
`ppz` and `lab` a specialist's practice, `dz` a health centre, `zjz` a public
health institute), each location a site keyed by the page's key and a hash of the
location, each activity (`Šifra djelatnosti`, `Djelatnost`, the list's footnote
marks dropped: `ortodoncija20` → `ortodoncija`) a qualification
(`hr-hzzo-djelatnost`), and each municipality a home nursing provider serves
another (`hr-hzzo-podrucje`). The same code in two lists (a home nursing
provider that also does home physiotherapy) is two pages, one per list.

The pharmacy list and the hospital directory number nothing. A pharmacy or depot
(`HR-HZZO-LJEK`) is keyed by ten hexadecimal digits derived from its
institution's name and its address (postcode, street, number), a hospital
(`HR-HZZO-BOL`) by ten derived from its name; the page address ends with `hrp`
or `hrb` and the key (`/hr/ustanova/ljekarna-primjer-hrp3fa9c01b2e`). A
pharmacy that moves or is renamed, or a renamed hospital, gets a new page, and
the old one is removed after two runs without it. A pharmacy institution's
seat (`sjedište`) is its registered office: skipped when the institution lists
pharmacies, kept when it lists nothing else (a health centre whose pharmacy is
at its seat). The pharmacies' status (`ustanova`, `privatna ljekarna`, `zakup`)
is never read.

### Minimisation and what is left out

Each row is read for the regional office (to know its counties), the
institution's code and name, the doctor's code and names, and the address
(settlement, street, number, town or municipality). The premises' status (DZ,
zakup, vlastiti prostor), the ownership (Javno, Privatno) and the number of
insured persons are never read into a row. A row whose given name is empty
names a team, not a doctor (`OPĆA MEDICINA17 DZ BJELOVARSKO-BILOGORSKE ŽUP.`):
it is skipped and counted (`team without a named doctor`). A quarantined line
keeps its codes only, never a name.

From the lists of institutions, each row is read for the office, the
institution's code, name and type, its activity, its location (the town and
the street and number in one cell; a home nursing provider's seat with its
postcode, settlement, street and number; a laboratory's settlement,
municipality, street and number) and, for home nursing, the municipality served.
The ownership, the status (DZ, UST, PP), the numbers of surgeries, nurses and
physiotherapists contracted, the diagnostic procedures' codes and the notes are
never read into a row; a provider's total (`… UKUPNO`) and the notes under a
table are skipped and counted. An outpatient row that names several towns
(`Otočac, Senj`) is split only when its address cell gives each town its own
address (`Vladimira Nazora 21, Otočac; Stara cesta 43, Senj`); otherwise it is
quarantined (`several locations`), as is a row without an institution code. A
home physiotherapy row names the towns a provider works in, without an address:
one site per town. Many private practices carry their holder's name; the
legitimate-interest assessment covers them
([`lia-croatia-doctors.md`](./legal/lia-croatia-doctors.md)), and an objection
suppresses the page under its own scheme.

Not listed: the on-call pharmacies, palliative-care
coordinators, patient transport, school medicine and occupational medicine
lists, and the networks (`Mreža …`), which name no place to visit.

### Names

The lists write names in their own shorthand, in capitals, or under a company's
legal name. The import writes them the way Croatian does, in sentence case
(`src/sources/hr/labels.ts`, #350). It only expands, re-cases or drops what the
list wrote, and never adds a word the list does not give:

- a doctor's practice: a health centre's (`O.DZ Zagreb-centar
  lok.Medveščak-om.`) as the health centre and its location (`Dom zdravlja
  Zagreb – Centar, Medveščak`), the counties' abbreviations (`Zag.žup.`,
  `Prim.-Goranske.žup.`, `BBŽ`) and the abbreviated towns (`D.Miholjac`) in
  full; a private practice (`P.O.Čigoja-Šibarić dr.Bosiljka - opća med.`) as
  the doctor's (`Privatna ordinacija dr. Bosiljka Čigoja-Šibarić`); a practice in
  a health institution (`O.u ust.za zdrav.skrb …`) as the institution
  (`Ustanova za zdravstvenu skrb …`). The activity the name ends with (`-om.`,
  `- stomatolog`) is dropped: the page says the doctor's kind. Any other name
  is kept, cased when written in capitals;
- a pharmacy or depot: its brand, without the legal form (`FARMACIA zdravstvena
  ustanova za ljekarničku djelatnost` → `Farmacia`, `Zdravstvena ustanova
  Ljekarna "Jadran"` → `Ljekarna Jadran`), the quotes, the pharmacists' degrees
  (`mag.pharm.`) and `d.o.o.`. Capitals are cased (`Ljekarne "JOUKHADAR"` →
  `Ljekarne Joukhadar`), the list's misspelt noun corrected (`Ljakrne`) and a
  health centre written in full (`DZ Gospić` → `Dom zdravlja Gospić`). A brand
  with several pharmacies adds each one's street (`Ljekarne Prima Pharme,
  Avenija Dubrava`), with the house number when two share the street;
- a hospital: the common words the directory capitalises written in small
  letters (`Klinika za Dječje Bolesti Zagreb` → `Klinika za dječje bolesti
  Zagreb`), proper names kept (`Sveti Duh`, `Krapinske Toplice`).

A page's key is derived from the list's own words, never from these names, so
a renamed page keeps its address. Its slug is set when it is created and kept
afterwards: the import's role may not write it.

On HZZO's files of December 2026 (re-measured for #350 against the live lists
and places, as `apercura_etl`), 1,140 pharmacy and depot pages and 31 of the 63
hospitals were renamed, 4,578 of the 6,783 sites took a new practice name, and
776 sites a new postcode (631 corrected, 145 that had none). Twelve
pharmacies were placed anew, eleven of them unplaced before. Together that is
5,786 of the 6,595 pages (87.73%), none unpublished.

### Places and precision

`etl:places --country hr` (or the first `etl:hr`) imports the 20 counties and
the City of Zagreb as departments (`1`–`21`, by their official codes), and
GeoNames' 572 second-level divisions as communes: the towns and municipalities,
and the City of Zagreb's 17 city districts, which the lists name as a Zagreb
practice's municipality. Istria's bilingual names are written in Croatian
(`Umag`, not `Umag-Umago`). The settlements (about 12,400, with their postcodes)
are kept as a locator in `directory.meta` (`hr:locator`), and written to
`directory.place_names` (source `hr-places`) so the search finds a village in its
municipality; "Zagreb" finds the City of Zagreb. The locator also keeps Zagreb's
streets: each house number of the register is put in the district whose polygon
holds its point, and a street wholly in one district keeps that district, a
street across districts its house numbers and their districts (5,213 streets,
91 across districts, December 2026); with the streets of Zagreb County's
settlements, by name. Points are never kept: a practice stays at its district's
point. The locator is about 2 MB; reading the archive takes about 8 s and 700 MB.

A practice is placed in the town, municipality or district its row names, among
the counties of the insurer's regional office (`PU Zagreb`: the City of Zagreb
and Zagreb County), at its settlement's point; without the settlement, at its
municipality's seat; with an unknown municipality, at its settlement found by
name in the office's counties. Precision is always `city`: the lists give no
coordinates, and no geocoder is called. A postcode is written only where the
settlement has exactly one (not in Zagreb, which has several).

A settlement's post offices are the register's (#350): those of the addresses of
the register's settlement of its name nearest it (within about 12 km), each
holding at least 5% of them. GeoNames' postal file knows 309 post offices and
gives a village the head office its own office reports to (Josipdol `47300`,
Ogulin's, where the register says `47303`). A settlement the register does not
have keeps GeoNames' office, and so does a town with several offices one of
which is GeoNames' (Sesvete: `10360`, though some of its streets are `10361`).
On the places of December 2026, 6,749 of the 12,406 settlements matched the
register and 3,706 of them changed. A town a pharmacy list abbreviates
(`G. Stupnik`, `V.Gorica`, `R.Gora`) is written in full when one place's name
fits, a town or municipality first, before its post office is used to place it.
The address's town line is the settlement (`sites.commune_label`, carried as
`locality` by migration 0041, as 0033 does for Slovenia).

An institution's location is placed the same way, its town standing for both
the settlement and the municipality the outpatient list does not tell apart;
when its office's counties hold no place of that name (`Pag i Novalja`, a
provider of one office working across a county line), anywhere in Croatia.

A list that writes only the city ("Zagreb", "Grad Zagreb": the pharmacies, the
hospitals, some outpatient care) names no city district (#292). Such a practice
is put in the district of its street and house number, the register's street
matched word for word, else in another form of its words (`Kišpatićeva` for
`Ulica Mije Kišpatića`, `Av. G. Šuška` for `Avenija Gojka Šuška`), else with
fewer of them; on a street across districts by its number, or by its
neighbours' of the same side when they agree. When the district cannot be told
(a street the register does not know, a street of two districts without a
number), the practice is in the City of Zagreb as a whole: its site's place is
the department `21`, listed on the city's pages and on none of its districts',
never in a district picked by default. Its post office is the list's (`10000`),
never one GeoNames gives a settlement of the city (`10000 Sljeme`). A practice
of the Zagreb office that the list puts in a town of Zagreb County whose name
is the last word of its street (`Avenija Dubrava 49, 10342 Dubrava`) is moved
to Zagreb when that street is Zagreb's word for word and none of the town's
streets in the register is it, without the town's post office.

### Guards

Per list, as Slovenia's: quarantine within 1% (10% for the outpatient list,
whose rows of several towns are quarantined) and a floor of rows (never
approvable: 700 family doctors, 90 paediatricians, 90 gynaecologists, 650
dentists, 220 outpatient rows, 200 home nursing rows, 40 laboratories, 400
pharmacies, 20 hospitals), and at
most 5% more or fewer pages or 15% more or fewer bytes than
the last successful run that read it (approvable). At least 98% of the practices
must be placed in their municipality (approvable). Then the market's circuit
breakers on its own pages.

### Schedule and monitoring

The scheduler runs `etl:hr` every Sunday at 04:30 UTC, a day no other import
runs (`ETL_HR_SCHEDULE_ARGS` passes it flags); the lists change about once a
month, and an unchanged set of files ends the run after its download. Exit
codes: 1 failed, 2 blocked, 3 imported without a list that could not be fetched
or read. Environment: `ETL_HR_SOURCES`, `ETL_HR_PAGE_URL`, `ETL_HR_GEONAMES_URL`,
`ETL_HR_POSTCODES_URL`, `ETL_HR_ADDRESSES_URL`, `ETL_HR_DISTRICTS_URL` and
`ETL_HR_SOURCE_DIR` (like `--source-dir`).

### Measured run (files of 3 November 2026)

A dry run over the live page and files, GeoNames' places imported first (21
departments, 572 communes, 12,406 settlements, 11,483 other names): 4,906 lines,
4,699 named doctors (2,169 family doctors, 240 paediatricians, 224
gynaecologists, 2,066 dentists), 207 teams without a named doctor skipped, none
quarantined. 4,699 practices, all placed and located: 4,693 at their
settlement in their municipality, 3 at their municipality's seat, 3 by their
settlement in the office's counties; 3,660 with a postcode. 461 indexable
listing pages. The four downloads and the merge take about ten seconds.

With the lists of institutions (#250, dry run of 30 November 2026): the
outpatient workbook's 711 lines gave 665 rows and 372 institutions (97
polyclinics, 123 specialists' practices, 23 health centres, 23 public health
institutes, 106 home physiotherapy providers), 46 lines quarantined (36 naming
several towns without an address each, 10 without a code) and 26 notes skipped;
the home nursing list 591 rows and 177 providers (178 totals skipped); the
laboratories 120. Their 857 sites: 853 placed (689 at their settlement in their
municipality, 3 at their municipality's seat, 161 by their settlement in the
county), 4 unplaced, whose town the list misspells or shortens (`Klanjac`,
`Bedekovčica`, `Zelina`, `Biograd`). With the doctors: 5,368 pages, 5,556
sites, 5,552 placed.

With the pharmacies and hospitals (#251, dry run of 30 November 2026): 1,360
pharmacy lines gave 1,164 pages (1,140 pharmacies, 24 depots; 196 seats beside
their pharmacies skipped, 4 health centres' seats kept, none quarantined), 1,153
placed (38 by their post office, the list writing their town `Sl. Brod` or
`V.Gorica`), 11 unplaced; 63 hospitals, all placed (5 by their post office, the
directory writing `Grad Zagreb`). Everything together: 6,595 pages, 6,783 sites,
6,768 placed.

With Zagreb's streets (#292, HZZO's files and the register's addresses as
downloaded on 1 December 2026): of the 358 sites whose list writes only the
city, 323 are placed in the district of their street and 35 in the City of
Zagreb as a whole (16 home physiotherapy providers without a street, 9
outpatient sites, 8 pharmacies, 1 hospital, and 1 family doctor whose row has
no street); one pharmacy (`Avenija Dubrava 49`) moves from the municipality of
Dubrava to Zagreb. Zagreb's 222 pharmacies, 201 of them in Gornji grad –
Medveščak before, are now spread over 17 districts (Medveščak 14), 8 in the
city as a whole; its 13 hospitals over 6 districts, 1 in the city. The dry run
changes 334 of 6,595 pages (5.06%) and unpublishes none.

### Local development

```sh
bun run --cwd packages/etl fixtures:hr                       # regenerate the synthetic fixtures
bun run etl:places --country hr --source-dir packages/etl/fixtures/hr
bun run etl:hr --source-dir packages/etl/fixtures/hr --offline
ETL_TEST_DATABASE_URL=… bun run --cwd packages/etl test     # includes test/hr-integration.test.ts
```

The fixtures (`packages/etl/fixtures/hr`) are synthetic: made-up doctors in the
insurer's exact layout (`PRIMJER`, `UZORAK`, codes from `5550001`), a team
without a named doctor, made-up institutions in the three lists' layouts (codes
from `555100001`: a polyclinic in two towns, a practice named after its made-up
holder, a row of two towns split and one quarantined, home physiotherapy, home
nursing with its totals, laboratories), the insurer's page with the seven links, and GeoNames'
real codes, names and points for one town in each county and three of Zagreb's
districts, with a few settlements and postcodes.

## The Netherlands

`etl:nl` builds the Netherlands' directory (`/nl`, in Dutch) from the Health and
Youth Care Inspectorate's register of established pharmacists and RIVM's list of
hospital locations (issue #246,
[ADR 0002](./adr/0002-multi-country.md#netherlands-nl)). Everything above about
roles, ownership, the outbox and `--approve` applies, and the run is Cyprus's:
each list on its own, so a list that cannot be read is left out (exit code 3) and
keeps its pages; this section says what differs.

```sh
bun run etl:places --country nl          # once (etl:nl does it on its first run), then yearly
bun run etl:nl                           # weekly
bun run etl:nl --dry-run                 # everything, then roll back
bun run etl:place-names --country nl     # after the places: GeoNames' localities (Scheveningen)
bun run etl:nl --approve=<run_id> --source-dir <dir>   # accept a blocked run, on the files it kept
```

A Dutch page is a **pharmacy site, a hospital location or a GP out-of-hours post,
never a person**: the
register lists each pharmacy once per pharmacist established there, with the
pharmacist's name and BIG number, and only the pharmacy's columns are read. The
BIG register stays the route for checking who claims a page
([`docs/data-requests/nl-big-register.md`](./data-requests/nl-big-register.md)).

### Sources

Verified on 30 November 2026. Every credit is printed on every Dutch page and on
the data sources page (`/nl/gegevens`), and kept in `netherlands.registries`
(`packages/core/src/country/nl.ts`).

| File                      | Distribution                                                                                                                                     | Terms and credit                                                                                                                                                                                                                         | Format, rows (30 November 2026)                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `apothekersregister.csv`  | [Register van gevestigde apothekers](https://www.igj.nl/documenten/2017/08/17/register-van-gevestigde-apothekers), its CSV renamed weekly        | CC0 1.0 (igj.nl: "Tenzij anders vermeld … CC0"). Credited `Register van gevestigde apothekers: Inspectie Gezondheidszorg en Jeugd (IGJ), CC0 1.0; …`                                                                                     | CSV (`;`, UTF-8 with BOM, CRLF), 2,200 lines, 220 kB                                  |
| `ziekenhuislocaties.xlsx` | [Ziekenhuislocaties 2026](https://www.vzinfo.nl/documenten/ziekenhuislocaties-2026) (RIVM, VZinfo.nl)                                            | "Informatie uit VZinfo.nl is vrij te gebruiken mits duidelijk wordt verwezen naar VZinfo.nl." Credited `Bron: VZinfo.nl, RIVM`                                                                                                           | XLSX, 248 locations, 36 kB, reference month March 2026                                |
| `huisartsenposten.json`   | [Locaties huisartsenspoedposten 2025](https://www.vzinfo.nl/eerstelijnszorg/regionaal/hap) (RIVM, VZinfo.nl): the map's config, table and points | [vzinfo.nl/over](https://www.vzinfo.nl/over): "Informatie uit VZinfo.nl is vrij te gebruiken mits duidelijk wordt verwezen naar deze site." Credited `Bron: VZinfo.nl, RIVM (gebaseerd op de Benchmark huisartsenspoedposten van InEen)` | JSON (a CSV and a GeoJSON in RD New), 103 posts, 24 kB, reference month December 2025 |
| `cbs-gebieden.json`       | CBS StatLine, [Gebieden in Nederland 2026](https://opendata.cbs.nl/statline/#/CBS/nl/dataset/86247NED/table) (OData `86247NED`)                  | CC BY 4.0, `Bron: CBS`                                                                                                                                                                                                                   | JSON, 342 municipalities                                                              |
| `pdok-gemeenten.json`     | PDOK Locatieserver, `type:gemeente` (four pages of 100)                                                                                          | CC0 1.0 (BAG, Kadaster)                                                                                                                                                                                                                  | JSON, 342 municipal centres                                                           |
| `pdok.json` (offline)     | PDOK Locatieserver, `free` search per address (`type:adres`, else `type:postcode`); `reverse` search per post's point (`type=adres`)             | CC0 1.0 (BAG, Kadaster)                                                                                                                                                                                                                  | One request per new address or point; cached                                          |

The register's CSV is renamed every week (`apothekersregister20261126.csv`): each
run reads the document page for its link, unless `ETL_NL_APOTHEKEN_URL` names the
file. RIVM's workbook gets a new address each year
(`ETL_NL_ZIEKENHUIZEN_URL`; the default is the 2026 edition).

RIVM's map of the posts (verified on 2 December 2026) is drawn on VZinfo.nl from
three files under `https://cstm.rivm.nl/vzinfo/custom-vzinfo-data/maps/`: the
map's configuration (`maps/locaties-huisartsenposten-2025/config.json`: its title,
its reference month, "Peildatum december 2025", and the names of the two other
files), its table (`klik_hap_2025.csv`, the CSV the map offers for download: id,
`Naam`, the cooperation with a hospital, `Plaats`) and its points
(`locationfiles/hap103_2024.json`, a GeoJSON in the Dutch national grid, EPSG:28992,
by the same id). `etl:nl` reads the configuration
(`ETL_NL_HUISARTSENPOSTEN_URL`; the next edition's map will be `…-2026`), then the
two files it names, and keeps the three as one JSON file, checksummed as one. The
map credits "Gebaseerd op Benchmark huisartsenspoedposten 2024 (InEen, 2025);
bewerkt door het RIVM"; its terms are VZinfo.nl's, quoted above. The 2024 and
2025 tables share their 103 ids. RIVM's page counts 101 posts: the three sites of
the Zuidwest-Drenthe and Noordwest-Overijssel cooperative (DZDNO) are one post in
its count and three rows of the map, three pages here. Rejected, because their
terms are not open or they hold no list: InEen's and the cooperatives' own
websites, Zorgkaart Nederland and other private directories; CBS's microdata
copy of RIVM's addresses ("Adresgegevens en xy-coördinaten van huisartsenposten",
access through CBS's microdata procedure only).

### Kinds and fields

- Pharmacies (`apotheek`): every row of the register with a pharmacy. Read:
  `Vestigingsnummer`, `Officiëlenaam`, `Bezoekadres`, `Postcode`, `Plaats`.
  Never read: `KvKnr` (the business's number: a sole trader's names a person),
  `BIGregistratienr`, `Vrl`, `Tussenvg.`, `Achternaam` (the pharmacist). Blank
  rows (a pharmacist without a site) are not counted; a pharmacy without a Dutch
  postcode (Bonaire, Sint Eustatius, Saba) is skipped. The page prints the name
  the pharmacy trades under (after `h.o.d.n.`, `h/o`, a `|` or `locatie
  Apotheek`) without its company form (`B.V.`, `V.O.F.`, `C.V.`, `N.V.`), and a
  hospital pharmacy named after the hospital's foundation as the hospital's
  pharmacy (`Stichting Ziekenhuis Gelderse Vallei` → `Apotheek Ziekenhuis
  Gelderse Vallei`, `pharmacyName`, #357); its key still comes from the
  register's name.
- Hospitals (`ziekenhuis`): RIVM's types "Algemeen ziekenhuis", "Academisch
  ziekenhuis" and "Kinderziekenhuis"; outpatient clinics (`buitenpolikliniek`):
  "Buitenpolikliniek". Read: `Locnr`, `Naam`, `Straat`, `Nummer`, `Postcode`,
  `Plaats`, `Type`; the explanation sheet's "Peildatum" is the list's reference
  month (`stats.sources.ziekenhuizen.asOf`). Not printed: the organisation's name.
- GP out-of-hours posts (`huisartsenpost`, `NL_OUT_OF_HOURS_POST`, the cross-market
  `urgent-care` kind): every row of RIVM's map. Read: `id`, `Naam`, `Plaats` and
  the point. Not read: the cooperation with a hospital and the opening hours
  ("HAP alle ANW-uren plus SEH 24/7"), which describe the post for RIVM's
  reachability analysis, not hours a patient can rely on. A name that names no
  post (a bare town, `Nijmegen`; a hospital's site, `Locatie Leyweg`; `CHPA`) is
  printed `Huisartsenpost Nijmegen`, `Huisartsenpost Leyweg`, `Huisartsenpost CHPA`;
  `Ij` is printed `IJ` (`Oude IJssel`). The map gives no address, postcode or
  telephone number: a post's page has none, and no phone is promised (#314).
- Listing slugs are singular (`apotheek`, `ziekenhuis`, `buitenpolikliniek`,
  `huisartsenpost`): Germany's pharmacies are `apotheken`.

### Identifiers

- `NL-KVK`: a pharmacy's KvK establishment number, twelve digits as the register
  writes them; a page URL ends with `-a000018005195`.
- `NL-IGJ`: a pharmacy the register lists without one (104 rows, mostly hospital
  pharmacies), keyed by ten hexadecimal digits of a hash of its postcode, street
  and name (`-x3fa9c01b2e`): a renamed or moved one gets a new page.
- `NL-RIVM`: a hospital location's number in RIVM's database (`Locnr`, six
  digits, `-z101804`).
- `NL-HAP`: a GP out-of-hours post's id on RIVM's map (one to four digits,
  `-h67`), the same from one edition to the next.

### Places and precision

`etl:places --country nl` (or the first `etl:nl`) imports CBS's twelve provinces
as departments (`27` Noord-Holland, CBS's `PV27`; slug `noord-holland`) and its
342 municipalities as communes (`0363` Amsterdam; slugs unique within a province,
`s-gravenhage`, `sudwest-fryslan`), with their population and the centre PDOK's
location server gives them. No postcode list is kept on the places: a postcode
is found by the places of care at it (`sites_postcode_place_idx`), a four-digit
area too (`1431`).

Every address is asked of PDOK's location server, the BAG through Kadaster
(CC0 1.0): by postcode and house number (the first number after the street's
name, `Heidelberglaan 100 Kamer D00.204` → 100), else by postcode alone. The
answer gives the point (`address` precision for an address, `street` for a
postcode's centre), the municipality's CBS code, which places the page, and the
town (woonplaats), which the address prints (`Hellevoetsluis`, in Voorne aan Zee).
Answers are cached in `directory.geocode_cache` (provider `pdok`, keys
`nl:1431LA:1`); an address found nowhere is asked again after 30 days. A place the
BAG does not know is placed by the municipality its town names, else left out.

A post, which RIVM's map gives a point and no address, is asked the other way
round: its RD point is converted to WGS84 (`rdToWgs84`, the approximation of
Schreutelkamp and Strang van Hees, within 1.3 m of PDOK's own conversion over the
103 posts), and the location server's `reverse` search gives the nearest BAG
address (key `nl:pt:5.12345,52.12345`). Within a kilometre (the farthest post is
383 m from its nearest address, inside a hospital campus), that address's
municipality places the page and its town is printed (`Geleen`, `Zaandam`,
`Beugen`); its street and postcode are not, since the nearest door is not the
post's. The page's point is RIVM's (`address` precision, `geo_source = 'rivm'`).
Beyond a kilometre, or without an answer, the post is placed by the municipality
its town names, at the municipality's centre.

A post is then matched to the places of the other lists (`matchNlPosts`): the same
name once case, accents and punctuation are set aside (the page's name or the one
RIVM writes), in the same municipality, within 250 m of the post's point (the other
place at its address or postcode, never at a municipality's centre). The places
compared are the run's other rows, then the stored places of a list the run
leaves out. One such place: the post gets no page of its own (`stats.batch.matching.pairs`);
several: neither page nor match (ambiguous).

The page prints the town the BAG gives, not the municipality: migration
`0042_nl_market` adds `sites.commune_label` to the Dutch pages' read model as
`locality` (as `0033` and `0041` do for Slovenia's post offices and Croatia's settlements), so `Voorbeeldsingel 3,
3221 LM Hellevoetsluis` reads as the post writes it while the page is listed in
Voorne aan Zee.

GeoNames' Dutch postcode file (`NL_full`, CC BY 4.0) was considered and set aside:
it names no municipality for the postcodes of Voorne aan Zee (a 2023 merger), and
a point per postcode is coarser than the BAG's per address.

### Guards

Quarantine within 2% (never approvable), at least 100 lines and pharmacies and 5
hospital locations or posts (never approvable), and at most 10% (pharmacies) or
20% (hospitals, posts) more or fewer rows than the last successful run that read
the list (approvable). Then 98% of the places of care placed in their municipality
and 90% at their address, postcode or list's point (approvable), and the circuit
breakers on the Netherlands' own pages as everywhere. A pharmacy missing from two
registers in a row is removed, a hospital location or a post from one edition.

### Schedule and monitoring

The scheduler runs `etl:nl` every Sunday at 05:30 UTC (`docker/crontab`);
`ETL_NL_SCHEDULE_ARGS` adds flags. Exit codes as for Cyprus. An unchanged pair of
files is skipped. Environment: `ETL_NL_SOURCES`, `ETL_NL_APOTHEKEN_URL`,
`ETL_NL_APOTHEKEN_PAGE_URL`, `ETL_NL_ZIEKENHUIZEN_URL`,
`ETL_NL_HUISARTSENPOSTEN_URL`, `ETL_NL_PDOK_URL`,
`ETL_NL_PLACES_TABLE` (CBS's table of the year, `86247NED` for 2026) and
`ETL_NL_SOURCE_DIR` (like `--source-dir`).

### Measured run (files of 26 and 30 November 2026)

A dry run over the live files, places imported first (12 provinces, 342
municipalities, all with a centre): the register's 1,969 rows gave 1,964
pharmacies (5 in the Caribbean Netherlands skipped, none quarantined), RIVM's 248
rows 112 hospitals and 136 outpatient clinics. 2,007 distinct addresses asked of
PDOK, all found: all 2,212 places of care placed by the municipality the BAG
names, 2,190 at their address and 22 at their postcode's centre, none at a
municipality's centre. 560 listing pages, 264 indexable. 47 seconds, most of it
the location server; a second run reads every address from the cache.
`etl:place-names --country nl` then gave 3,445 other names to 2,102 localities.

### Measured run with the posts (files of 2 December 2026, #335)

An import of the day's register and hospital list (2,212 pages), then a dry run
of the three lists: RIVM's map gave 103 posts, none quarantined, all 103 placed in
their municipality by the BAG address nearest their point (100%), all at RIVM's
point, 0 matched to a pharmacy or hospital and 0 ambiguous. +103 pages, all
indexable; 0 of the 2,212 pages changed and none unpublished; 667 listing pages,
278 indexable (before: 560 and 264). No breaker trips: release task
`335-nl-huisartsenposten` (`etl:nl --force`, `markets: ["NL"]`) has no `approve`
bound. The printed town is the BAG's where it differs from RIVM's: `Geleen`
(Sittard-Geleen), `Zaandam` (Zaanstad), `Alphen aan den Rijn`, `Capelle aan den
IJssel`.

### Local development

```sh
bun run --cwd packages/etl fixtures:nl                       # regenerate the synthetic fixtures
bun run etl:places --country nl --source-dir packages/etl/fixtures/nl
bun run etl:nl --source-dir packages/etl/fixtures/nl --offline
ETL_TEST_DATABASE_URL=… bun run --cwd packages/etl test     # includes test/nl-integration.test.ts
```

The fixtures (`packages/etl/fixtures/nl`) are synthetic: made-up pharmacies in the
register's exact CSV form (`Voorbeeldapotheek Centrum`, establishment numbers from
`990000000001`, every row naming the made-up pharmacist `T. van Testpersoon`, BIG
`99999999901`, which no page may show), a Caribbean row and a blank row, five
made-up hospital locations in RIVM's workbook form, five made-up posts of RIVM's
map (one named as a fixture hospital at its door, matched; one a kilometre from any
address, placed by its town), the location server's answers
for their addresses (one address missing, located at its postcode), and the real
municipalities' codes and names with rounded populations and centres.

## Belgium

`etl:be` builds Belgium's directory (`/be` in Dutch, `/be-fr` in French) from the
open lists of two of its regions: Flanders' care facilities recognised by the
Department of Care, and Wallonia's establishments for older people (issue #247,
[ADR 0002](./adr/0002-multi-country.md#belgium-be)); and from INAMI/RIZIV's
national list of the maisons médicales paid by the forfait, the community health
centres of the three regions (#333). Everything above about
roles, ownership, the outbox and `--approve` applies, and the run is the
Netherlands': each list on its own, so a list that cannot be read is left out
(exit code 3) and keeps its pages; this section says what differs.

```sh
bun run etl:places --country be          # once (etl:be does it on its first run), then yearly
bun run etl:be                           # monthly
bun run etl:be --dry-run                 # everything, then roll back
bun run etl:place-names --country be     # after the places: GeoNames' other names (Anvers, Luik)
bun run etl:be --approve=<run_id> --source-dir <dir>   # accept a blocked run, on the files it kept
```

A Belgian page is a **place of care, never a person**: the Data Protection
Authority's decision 149/2023 keeps practitioners opt-in (claimed pages only), and
Wallonia's list's directors and representatives are never read. Brussels' and
Wallonia's hospitals have no open list, and the national list of pharmacies needs
the AFMPS's permission
([`docs/data-requests/be-afmps.md`](./data-requests/be-afmps.md)): the data pages
say they are not covered yet.

### Sources

Verified on 30 November 2026. Every credit is printed on every Belgian page and on
the data sources pages (`/be/gegevens`, `/be-fr/donnees`), and kept in
`belgium.registries` (`packages/core/src/country/be.ts`).

| File                           | Distribution                                                                                                                                                                                                                                                                                                                                                                                                         | Terms and credit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Format, rows (30 November 2026)          |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `vazg-zorgvoorzieningen.json`  | [Zorgvoorzieningen erkend door het Departement Zorg](https://metadata.vlaanderen.be/srv/api/records/9531f406-ca7c-4987-9e8b-37de471a57b3), Digitaal Vlaanderen's OGC API (`collections/POI/items`, `PRODUCT = 'GezondheidszorgEnWoonzorg'`, `limit=10000`)                                                                                                                                                           | [Modellicentie voor gratis hergebruik](https://www.vlaanderen.be/digitaal-vlaanderen/onze-oplossingen/open-data/voorwaarden-voor-het-hergebruik-van-overheidsinformatie/modellicentie-gratis-hergebruik) (any lawful use, commercial included, with the credit the publisher specifies). Credited `Bron: VAZG`                                                                                                                                                                                                                     | GeoJSON (WGS84), 5,516 features, 10.3 MB |
| `spw-etab-aines.csv`           | [Établissements pour aînés](https://geoportail.wallonie.be/catalogue/6bb4a41f-8477-4a0c-95f9-7d2807ee0589.html) (AViQ, Direction des Aînés; the Public Service of Wallonia's CSV download, `ETAB_AINES_31370.csv`)                                                                                                                                                                                                   | CC BY 4.0 (the Public Service of Wallonia's metadata). Credited as the metadata asks: `Source : Agence pour une Vie de Qualité (AViQ) - Etablissements pour ainés (hors territoire de la Communauté germanophone), CC BY 4.0 ; modifié par Apercura`                                                                                                                                                                                                                                                                               | CSV (`;`), 850 records, 0.4 MB           |
| `inami-maisons-medicales.xlsx` | [Liste des maisons médicales / Lijst van de medische huizen](https://www.inami.fgov.be/fr/themes/soins-de-sante-cout-et-remboursement/les-prestations-de-sante-que-vous-rembourse-votre-mutualite/soins-dans-les-maisons-medicales), INAMI/RIZIV's workbook [`lijst_liste_medische_huizen_maison_medicale.xlsx`](https://www.inami.fgov.be/SiteCollectionDocuments/lijst_liste_medische_huizen_maison_medicale.xlsx) | INAMI's [disclaimer](https://www.inami.fgov.be/fr/disclaimer) ([Dutch](https://www.riziv.fgov.be/nl/disclaimer)): "Sauf mention contraire, les informations que vous trouvez sur le site web de l'INAMI sont libres de droit. Les informations peuvent être utilisées gratuitement mais moyennant mention de la source." The workbook states no other terms. Credited `Source : INAMI, liste des maisons médicales (paiement forfaitaire)` (`Bron: RIZIV, lijst van de medische huizen (forfaitaire betaling)` on the Dutch pages) | XLSX, 286 centres, 30 kB                 |
| `be-geonames.txt`              | GeoNames' [`BE.zip`](https://download.geonames.org/export/dump/BE.zip)                                                                                                                                                                                                                                                                                                                                               | CC BY 4.0, `GeoNames, geonames.org`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | TSV, 565 municipalities, 12,416 places   |
| `be-postcodes.txt`             | GeoNames' postal [`BE.zip`](https://download.geonames.org/export/zip/BE.zip)                                                                                                                                                                                                                                                                                                                                         | CC BY 4.0, `GeoNames, geonames.org`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | TSV, 2,785 postal localities             |

Flanders' list is republished monthly. Wallonia's is the Public Service of
Wallonia's own download, extracted afresh (`DATE_TRANS`: 30 November 2026 for
every record of the file read on 1 December 2026) on no schedule its metadata
states (#280). The import read ODWB's JSON copy of it until #280: that copy
stood still for three years, every record dated 13 October 2023, until ODWB
synced it again on 30 November 2026 (`--wallonie-url` still reads that JSON
form). The date of the records read is kept in
`stats.sources.wallonie.listDate` and printed on the data pages; the pages never
say the list is monthly. Its NIS codes predate the 2025 mergers, which placing
handles.

INAMI's workbook was saved on 2 September 2026 (its document properties; the
server's `Last-Modified` header says 2018 and is not the list's date). INAMI
states no schedule: the import reads it every month, like the regional lists,
and no data.gov.be or other machine-readable copy of it exists (checked on 2
December 2026).

### Kinds and fields

- Flanders (`BE-VAZG`): the Department of Care's kinds `AlgemeenZiekenhuis`
  (`ziekenhuizen`, a hospital campus), `PsychiatrischZiekenhuis`
  (`psychiatrische-ziekenhuizen`), `Woonzorgcentrum` (`woonzorgcentra`),
  `PsychiatrischVerzorgingstehuis` (`psychiatrische-verzorgingstehuizen`),
  `CentrumGeestelijkeGezondheidszorg` (`geestelijke-gezondheidszorg`) and
  `DienstThuisverpleging` (`thuisverpleging`). Read: `NAAM`, `ALTNAAM` (the
  facility's name, for a campus or a site whose own name only says its kind),
  `STRAAT`, `HUISNUMMER`, `BUSNUMMER`, `POSTCODE`, `POITYPE_NAAM`, `LINK2` (the
  facility's CoBRHA record, `…/hcoid/WVG_VAZG10265`) and the point. Not read:
  `GEMEENTE` (often in French or a former municipality's name), and every other
  kind: a hospital's services (emergency, maternity, scanners: features of its
  campus), short stays, day centres, local service centres, assisted living,
  family care. A name in capitals is printed in mixed case, its abbreviations
  kept (`WZC De Populier Geraardsbergen`).
- Wallonia (`BE-AVIQ`): the care homes (`TYPE_ET` `MR`, listed with Flanders'
  woonzorgcentra). Read: `SPW_ID`, `ETAT`, `LIEN_ET`, `NOM_ET` (without its
  `(MR)`), `ADRESSE`, `CPOSTAL`, `COMM_INS`, `GPS_LAT`, `GPS_LON`, `TEL` (a
  landline only), `DATE_TRANS` (the list's date). Never read: `NOM_DIR`,
  `NOM_REPR_PO` (people), `NOM_PO` and `BCE_NNE_ID` (the organising body, a
  natural person for some), `MAIL` (often a person's), `FAX`. Service flats
  (`RS`) and day centres (`CJ`) are left out.
- A Walloon home with several sites is one record (`ETAT = OUV`) and one record
  per other site (`OUV_SITE`, its home's number in `LIEN_ET`), without a phone. A
  site at its home's own address (the same postcode, and the same street once
  accents, punctuation and spaces are dropped, or a point within 30 m) is the
  home listed twice: it has no page of its own (`skipped["site at its home's
  address"]`, 25 of the 50 sites in November 2026, all with a page of their own
  until #280: `Les Jours Heureux` in Lodelinsart had two). A
  site elsewhere (`Jour de Mai - Site 2`) keeps its page. A page an earlier
  edition gave such a site is removed by the first run that merges it, without
  waiting for a second edition (an owner-claimed one is kept for review), and its
  URL answers a permanent redirect to its home's page
  (`practitioners.merged_into_id`, migration 0048); listed on its own again, it
  comes back.
- INAMI (`BE-RIZIV`): the community health centres paid by the forfait
  (`wijkgezondheidscentra`, `/be-fr/maisons-medicales`, kind
  `BE_COMMUNITY_HEALTH_CENTRE`). The columns are found by their bilingual header
  (`Nr - N°` twice, `Naam - Nom`, `Adres - Adresse`, `Postnummer - Code postal`,
  `Gemeente - Commune`); the notes under the list (text in the second column
  only) are not rows. Read: the INAMI number (eight digits, an institution's), the
  three digits after it that say which care the forfait covers (`1xx`: general
  practice), the name, street, postcode and town. A centre whose forfait covers
  nursing only (`001`, one in December 2026) is no general practice and is left
  out; so is a centre whose name names a doctor by title (`Cabinet Médical Dr …`,
  two), since no practitioner is listed without signing up. A name or street in
  capitals is printed in mixed case, its accents and little words restored
  (`MAISON MEDICALE DU MIDI` → `Maison Médicale du Midi`). The list gives no
  phone, no point and no person: none is read, and neither are the workbook's
  document properties (who saved it).
- An INAMI centre a regional list already gives is not a page twice. It is
  matched strictly (`sources/be/match.ts`): the same postcode, the same street and
  number and the same name, each compared without case, accents, punctuation or
  spaces, against the places the run's regional lists give and, for a list the
  run leaves out, those the directory keeps. A centre matching one place, which
  no other centre matches, gives no page of its own: the place's page takes an
  activity of INAMI's list at its site (one card still, since a page shows one
  card per site), which credits INAMI, and a page an earlier run gave the centre
  is removed at once and redirects to the place's. A centre matching several
  places, or a place several centres match, is ambiguous and left out entirely.
  `stats.batch.matching` counts them.
- Listing slugs are Dutch and plural (`woonzorgcentra`): the Netherlands' are
  singular (`ziekenhuis`). They stay the keys; the French pages write them in
  French at the edge only (`/be-fr/maisons-de-repos/…`, #262), so an import
  never changes a URL.

### Identifiers

- `BE-VAZG`: a Flemish facility's number in CoBRHA, the federal database of care
  providers (`WVG_VAZG10265` → `10265`, a page URL ending `-v10265`). A facility
  with several sites of the kinds read (a hospital's campuses, a mental-health
  centre's sites) keys each one by that number, `s` and six hexadecimal digits of
  a hash of its kind, postcode and street (`-v10265s3fa9c0`): a moved site gets a
  new page. The page prints the number as CoBRHA does (`VAZG10265`).
- `BE-AVIQ`: a Walloon care home's number at the Public Service of Wallonia
  (`MR/193088113` → `193088113`, `-w193088113`).
- `BE-RIZIV`: a community health centre's INAMI number, eight digits, as INAMI's
  list writes it (`82653106`, `-r82653106`). The three digits after it (the care
  its forfait covers) may change and are not part of the key. An institution's
  number, never a practitioner's.

### Places and precision

`etl:places --country be` (or the first `etl:be`) imports GeoNames' ten provinces
and the Brussels-Capital Region as departments, by their NIS code (`10000`
Antwerpen … `90000` Namur, `04000` the Brussels-Capital Region, slug
`bruxelles-capitale-brussel-hoofdstad`), and its 565 municipalities of 2025 as
communes, by their NIS code (`44021` Gent), each with its postcodes. A
municipality is named in its language area's language (GeoNames' name), the
nineteen of Brussels under both their names (`Bruxelles / Brussel`), the nine of
the German-speaking Community under their German ones (`Kelmis`, `Sankt Vith`).
The same run writes the locator (`directory.meta`, `be:locator`): GeoNames'
populated places with their municipality, and every postcode's localities, each
in the municipality of its nearest populated place; and gives every locality's
name to its municipality in the search (`directory.place_names`, source
`be-places`: Borgerhout in Antwerpen, Laeken in Bruxelles / Brussel).

A site is placed in the municipality whose NIS code its list gives, when the code
is current; else in its postcode's only municipality; else, among its postcode's
municipalities, the one whose locality is nearest to the site's point, or, the
list giving no point (INAMI's), the one whose name or locality under that
postcode is the town the list writes (`SAMBREVILLE (Tamines)` and `LEDEBERG -
GENT` are read in their parts too); else the first by code; else, the postcode
unknown, the municipality of the locality nearest to its point within about 15
km. It is located at its list's point (`address` precision, a map pin), else at
its municipality's centre (`city`), as every INAMI centre. The address prints the municipality
(`Groenebriel 1`, `9000 Gent`).

### Guards

Quarantine within 2% (never approvable), at least 200 records and 100 sites in
Flanders' list, 100 records and 50 care homes in Wallonia's and 150 centres in
INAMI's (never approvable), and at most 10% more or fewer sites, 30% more or fewer bytes, than
the last successful run that read the list (approvable). Then 98% of the sites
placed in their municipality and 90% of those whose list gives points at their
list's point (approvable; INAMI's centres count as placed, never as unlocated), and the
circuit breakers on Belgium's own pages as everywhere. A site missing from two
editions in a row is removed. A list read from another address than the last
time (ODWB's JSON, then the Public Service's CSV) is compared by its rows only,
never its bytes.

### Schedule and monitoring

The scheduler runs `etl:be` on the first Sunday of the month at 06:30 UTC
(`docker/crontab`); `ETL_BE_SCHEDULE_ARGS` adds flags. Exit codes as for Cyprus.
Unchanged files are skipped (Flanders' OGC API answers in another
order on every download, so in practice a run reads both lists every month, and
an approval reads the blocked run's own files: `--work-dir`, then
`--source-dir`). Environment: `ETL_BE_SOURCES`
(`vlaanderen,wallonie,inami`), `ETL_BE_VLAANDEREN_URL`, `ETL_BE_WALLONIE_URL`,
`ETL_BE_INAMI_URL`,
`ETL_BE_GEONAMES_URL`, `ETL_BE_POSTCODES_URL` and `ETL_BE_SOURCE_DIR` (like
`--source-dir`).

### Measured run (files of 30 November 2026)

A dry run over the live files, places imported first (11 departments, 565
municipalities carrying 1,174 postcodes, 11,912 locality names): Flanders' 5,516
features gave 1,158 sites (4,350 of kinds not listed, 8 repeated sites, none
quarantined): 98 general hospital campuses, 43 psychiatric hospital campuses, 808
care homes, 39 psychiatric care homes, 83 mental-health centre sites and 87 home
nursing services, all with a point. Wallonia's 857 records gave 583 care homes
(196 service flats and 78 day centres left out, none quarantined), 579 with a
point. All 1,741 sites placed: 575 by their NIS code, 1,166 by their postcode;
1,737 at their list's point, 4 at their municipality's centre. 785 listing pages,
231 indexable. `etl:place-names --country be` then gave 4,009 other names to
2,255 localities.

### Measured run (#280, files of 30 November and 1 December 2026)

The Public Service of Wallonia's list: 850 records, 546 care homes (199 service
flats, 80 day centres and 25 sites at their home's address left out, none
quarantined), 542 with a point. Production's 1,741 pages (583 Walloon ones, read
from its sitemap; ODWB's copy of 2023) against it: the first run removes the 25
merged site pages at once and adds 12 homes, the 24 the list no longer has
counted missing (1,728 pages; 1.44% unpublished, over the 1% breaker); the
second removes those 24 (1,704 pages; 1.39% unpublished). The same import from
`origin/main` over ODWB's copy as synced again on 30 November 2026 (1,729 pages),
then this one over the live lists: blocked at 25 of 1,729 (1.45%) unpublished,
approved on its own files, every merged page pointing at its home; a third run
changed nothing. Release task `280-be-reimport-1` approves under 4% (2.80% if a
scheduled run of the former code reads ODWB's refreshed copy first, which counts
the 24 missing a run earlier), `280-be-reimport-2` under 3%.

### Measured run (#333, files of 2 December 2026)

INAMI's workbook (saved 2 September 2026): 286 centres, 283 read (one
nursing-only forfait and two names naming a doctor left out), none quarantined;
106 in Brussels, 100 in Wallonia (five of them in the German-speaking Community), 77 in
Flanders. Over an import of the same
day's Flemish and Walloon lists (1,705 pages), a dry run of the three: 283 new
pages, all indexable, every centre placed in its municipality (275 by their
postcode's only municipality, 8 by the town the list writes among their
postcode's municipalities, none by the first-by-code fallback) at its centre;
none matched to a regional list's place and none ambiguous (one centre,
`Maison Médicale Coquelicot`, shares a Walloon care home's address under its own
name and keeps its page); 0 of 1,705 pages changed, 0 unpublished, no orphan;
897 listing pages, 261 indexable (785 and 228 before). Release task
`333-be-maisons-medicales` reruns the import without an approval.

### Local development

```sh
bun run --cwd packages/etl fixtures:be                       # regenerate the synthetic fixtures
bun run etl:places --country be --source-dir packages/etl/fixtures/be
bun run etl:be --source-dir packages/etl/fixtures/be --offline
ETL_TEST_DATABASE_URL=… bun run --cwd packages/etl test     # includes test/be-integration.test.ts
```

The fixtures (`packages/etl/fixtures/be`) are synthetic: made-up places of care in
the OGC API's and the Public Service of Wallonia's exact forms (`WZC
Voorbeeldhof`, `Résidence Exemple des Saules`, CoBRHA numbers from `99901`, SPW
numbers ending in `9xx`), a Walloon home's site at the home's address (merged) and
another at its own address (a page), a hospital with
two campuses and its emergency department, a mental-health centre whose own name
only says its kind, a name in capitals, a home in Laeken and one in Borgerhout, a
Walloon home of Bastogne's former municipality, one without a point and one with a
mobile number, every Walloon record naming the made-up director `Testdirecteur
Exemple` that no page may show; INAMI's workbook (numbers `899…`) with six centres
of their own, one that is a Flemish home nursing service of the fixtures (matched,
credited there), two that are both one Flemish care home (ambiguous, left out),
one nursing-only and one named after a doctor (left out), one in an unknown
postcode, and 150 more to pass the floors; and GeoNames' real codes, names and
points for one municipality at least in each province.

## Denmark

`etl:dk` builds Denmark's directory (`/dk`, in Danish) from the Danish Medicines
Agency's list of the units that dispense prescriptions ("Liste over
receptekspederende enheder", Lægemiddelstyrelsen), issue #295,
[ADR 0002](./adr/0002-multi-country.md#denmark-dk). Everything above about roles,
ownership, the outbox and `--approve` applies, and the run is Malta's: one source,
so a list that cannot be read fails the run; this section says what differs.

```sh
bun run etl:places --country dk          # once (etl:dk does it on its first run), then yearly
bun run etl:dk                           # weekly
bun run etl:dk --dry-run                 # everything, then roll back
bun run etl:dk --approve=<run_id> --source-dir <dir>   # accept a blocked run, on the files it kept
```

A Danish page is a **pharmacy or one of its branches, never a person**: the list
names the pharmacy, never the pharmacist who holds its licence, and no register of
health professionals is read. The national register of health-care units (SOR),
which would bring the other places of care, has no licence yet
([`docs/data-requests/dk-sor.md`](./data-requests/dk-sor.md)).

### Sources

Verified on 1 December 2026 on the agency's pages. Every credit is printed on
every Danish page and on the data sources page (`/dk/data`), and kept in
`denmark.registries` (`packages/core/src/country/dk.ts`).

| File                                   | Distribution                                                                                                                            | Terms and credit                                                                                                                                                                                                                                                                                                                                                | Format, rows (1 December 2026)                                                      |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `lmst-apoteker.html`                   | The agency's page on pharmacies, [laegemiddelstyrelsen.dk/da/apoteker/apoteker/](https://laegemiddelstyrelsen.dk/da/apoteker/apoteker/) | Read for the list's link and its date only                                                                                                                                                                                                                                                                                                                      | HTML, 146 kB, one link "Liste over receptekspederende enheder pr. 1. oktober 2026." |
| `lmst-receptekspederende-enheder.xlsx` | The list, `~/media/<id>.ashx` on the agency's site (the id changes with each edition)                                                   | The agency's copyright page ([Ophavsret til vores materialer](https://laegemiddelstyrelsen.dk/da/om/ophavsret-og-logo/), updated 21 August 2025): "Du må gerne anvende og citere indhold fra vores hjemmeside og publikationer m.m., hvis du udtrykkeligt angiver Lægemiddelstyrelsen som kilde." Credit: `Kilde: Lægemiddelstyrelsen`. The logo is never used. | XLSX, one sheet "Rapport 1", 544 rows, 33,363 bytes                                 |
| `dk-geonames.txt`, `dk-postcodes.txt`  | GeoNames' `DK.zip` extract and postal codes ([download.geonames.org](https://download.geonames.org/export/))                            | CC BY 4.0. `GeoNames, geonames.org (CC BY 4.0)`                                                                                                                                                                                                                                                                                                                 | 5 regions, 99 second-level divisions, 1,159 postal codes                            |

The permission is not a named licence: it lets anyone use and quote the agency's
content when the agency is named as the source, which the import does on every page.
Its images need the agency's prior permission and its logo may not be used: the
import reads neither. The list holds no personal data (pharmacy numbers, names,
addresses and roles), so no licence question arises about people.

The page links one edition at a time under a media address that changes; the run
reads the page for the link whose text starts "Liste over receptekspederende
enheder" and dates the edition from that text (`pr. 1. oktober 2026` →
`2026-10-01`, `stats.sources.apoteker.listDate`), which the data page prints
beside the import's date and which never goes back. `ETL_DK_LIST_URL` names the
list directly when the page changes its layout.

### Kinds and fields

The list's role (`Enhedsrolle Navn`) says what a unit is:

- `Apotek` (159) and `Apotek-tillægsbevilling` (61): a pharmacy, under its own
  licence or an additional licence (`DK_PHARMACY`, kind `folkeapotek`, "Apotek");
- `Filial frivillig` (262), `Filial` (58), `Påbudt filial under tilskudsnedtrapning`
  (2): a branch a pharmacy runs elsewhere under its licence, a counter people walk
  into (`DK_PHARMACY_BRANCH`, kind `apoteksfilial`, "Apoteksfilial"), its page
  saying whose branch it is;
- `Internet-apotek` (2): an online-only pharmacy, with no counter: left out and
  counted in `skipped.online`;
- any other role: quarantined, never guessed.

Both kinds share one listing, `apoteker`. Read: the numbers, the name, the street,
the postcode, the postal district and the role; the list has nothing else (no
phone, no point, no pharmacist). The pharmacy outlets (apoteksudsalg),
over-the-counter outlets (håndkøbsudsalg) and collection points
(medicinudleveringssteder) are not on the list.

### Identifiers

A unit's key is its pharmacy number, and its branch number after `f` (`3`,
`3f1`), under the scheme `DK-LMST`; its page URL ends with `ap` and the key
(`/dk/virksomhed/viborg-svane-apotek-ap3`, `…-ap3f1`), and the page prints `3`
or `3-1`. A pharmacy missing from two editions in a row is removed (its page kept
if claimed).

### Places and precision

GeoNames' Danish extract gives the regions, the 98 municipalities (second-level
divisions, by their municipality code) and the populated places; its postal codes
give each postcode's district, municipality and point. The regions are those of
2027: the Capital Region and Region Zealand merge into Region Østdanmark (CPR
code 1086) on 1 January 2027, a month after the opening, so their municipalities
are placed in it already (`oestdanmark`), and the search finds it by the former
names too. Christiansø, which no municipality covers, is not a place.

A unit is placed in the municipality GeoNames gives its postcode, else in the one
municipality with a locality of its town's name, else left out; it is shown at
its postcode's point at city precision (no map pin): the list gives no
coordinates. Denmark writes its own town (`directory.writes_own_town`, migration
0050): a page, a listing's card and a search result print the postal district the
list writes after the postcode (`2900 Hellerup`, `8000 Århus C`, in the list's
spelling) where it is not the municipality's name. Postcodes are four digits,
read as Denmark's on its pages only.

### Guards

- The list: quarantine within 2%; at least 300 units and 300 pharmacies and
  branches (never approvable); an edition never older than the last one imported
  (never approvable); at most 10% more or fewer units and 40% more or fewer bytes
  than the last successful run (approvable).
- Placing: at least 98% of the units placed in a municipality (approvable).

### Schedule and monitoring

Every Saturday at 06:30 UTC (`docker/crontab`, after Sweden's; one import at a
time). An unchanged workbook ends the run after its download (exit 0). Exit codes:
1 failed, 2 blocked. `ETL_DK_SCHEDULE_ARGS` adds flags.

### Measured run (list of 1 October 2026, read on 1 December 2026)

A dry run on the live sources, on an empty database: 544 rows, 0 quarantined, 2
online-only pharmacies skipped, 542 units read (220 pharmacies, 322 branches),
542 placed by their postcode (100%), none by town, none left out; 542 indexable
pages, 102 listing pages of which 83 indexable. Places: 4 regions, 98
municipalities, 7,276 localities and 1,154 postcodes, 7,189 other names. Release
tasks `295-dk-open-1` (the places) and `295-dk-open-2` (the first import, after
it) open the market on deploy, with no `markets` condition (#273).

### Local development

```sh
bun run --cwd packages/etl fixtures:dk                       # regenerate the synthetic fixtures
bun run etl:places --country dk --source-dir packages/etl/fixtures/dk
bun run etl:dk --source-dir packages/etl/fixtures/dk --offline
ETL_TEST_DATABASE_URL=… bun run --cwd packages/etl test     # includes test/dk-integration.test.ts
```

The fixtures (`packages/etl/fixtures/dk`) are synthetic: made-up pharmacies and
branches in the agency's exact workbook (`København Eksempel Apotek`, numbers from
9001, invented streets), every role the list uses and an online-only pharmacy the
import leaves out, the agency's spelling of a district (`Århus C`, `Viby
Jylland`); and GeoNames' real codes, names and points for ten municipalities across
the four regions.

## Slovakia

`etl:sk` builds Slovakia's directory (`/sk`, in Slovak) from the eVÚC registers of the two
self-governing regions that publish them under an open licence: the Banská Bystrica region's
health facilities and pharmacies, and the Trnava region's (issue #296,
[ADR 0002](./adr/0002-multi-country.md#slovakia-sk)). The six other regions publish no open
extract yet ([`docs/data-requests/sk-regions.md`](./data-requests/sk-regions.md)): their places
are imported, and a search there answers that the region is not covered yet. Everything above
about roles, ownership, the outbox and `--approve` applies, and the run is the Netherlands': each
layer on its own, so a layer that cannot be read, or whose item no longer names an open licence,
is left out (exit code 3) and keeps its pages; this section says what differs.

```sh
bun run etl:places --country sk          # once (etl:sk does it on its first run), then yearly
bun run etl:sk                           # weekly (the scheduler: Wednesdays, 06:30 UTC)
bun run etl:sk --dry-run                 # everything, then roll back
bun run etl:place-names --country sk     # after the places: GeoNames' other names (Losonc)
bun run etl:sk --approve=<run_id> --source-dir <dir>   # accept a blocked run, on the files it kept
```

A Slovak page is a **facility, never a person**. About a third of the Banská Bystrica region's
facilities are named after their doctor ("Všeobecná ambulancia pre dospelých, MUDr. …, Zvolen,
(… s.r.o.)"): the page keeps the name as the register gives it, under its kind's label, on the
basis of [`lia-slovakia-facilities.md`](./legal/lia-slovakia-facilities.md). The professional
representative, mobile numbers and e-mail addresses the layers publish are never read.

### Sources

Verified on 1 December 2026 through each item's ArcGIS REST description
(`https://www.arcgis.com/sharing/rest/content/items/<id>?f=json`), which the import reads again on
every run. Every credit is printed on every Slovak page and on the data page (`/sk/udaje`), and
kept in `slovakia.registries` (`packages/core/src/country/sk.ts`).

| File                      | Layer (ArcGIS item)                                                                   | `licenseInfo`, verbatim                                              | Rows (1 December 2026), last edit             |
| ------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------- |
| `sk-bbsk-zariadenia.json` | Zdravotnícke zariadenia, Banská Bystrica region (`d15b09a04fb74996bfb0dcd9d9a64e3e`)  | `<p>CC BY</p>` ("Attribution 4.0 International" on opendata.bbsk.sk) | 3,256, 24 November 2026 (every night)         |
| `sk-bbsk-lekarne.json`    | Lekárne, Banská Bystrica region (`a82de9e420844bab862dcf968a0abc57`)                  | `<p>CC BY</p>` (the same)                                            | 271, 24 November 2026 (every night)           |
| `sk-ttsk-zariadenia.json` | Zdravotnícke zariadenia v TTSK, Trnava region (`217f47baebc64d4398db32cd4a281cca`)    | `Creative Commons Attribution 4.0 International (CC BY 4.0), eVUC`   | 1,930, 7 July 2025 (rows of 3 August 2023)    |
| `sk-ttsk-lekarne.json`    | EVUC Lekárne TTSK (aktualizované), Trnava region (`7b5f88d39eb94da292f6e957d8245845`) | `Creative Commons Attribution 4.0 International (CC BY 4.0), eVUC`   | 243, 16 December 2024                         |
| `sk-geonames.txt`         | GeoNames' [`SK.zip`](https://download.geonames.org/export/dump/SK.zip)                | CC BY 4.0, `GeoNames, geonames.org`                                  | 8 regions, 79 districts, 2,927 municipalities |
| `sk-postcodes.txt`        | GeoNames' postal [`SK.zip`](https://download.geonames.org/export/zip/SK.zip)          | CC BY 4.0                                                            | 5,233 post offices                            |

Each layer is read page by page (`resultOffset`, 1,000 features at a time, one request at a
time) into `sk-<id>.json`, beside its description (`sk-<id>.layer.json`, for its last edit, which
dates it) and its item (`sk-<id>.item.json`, for its licence). A layer is dated by its last edit;
the Trnava region's facilities by the date their rows carry (`F_Dátum_aktualizácie_`, kept as
`stats.sources["ttsk-zariadenia"].listDate` and printed on the data page), and the adapter's
`asOf` dates both Trnava registries on every page that comes from them.

### Kinds and fields

- Facilities: the register's kind (`DRUH_ZARIADENIA`, `F_Druh_zariadenia_`) maps to one of
  29 kinds (`skProfessionOfFacilityKind`, `packages/core/src/taxonomy/sk.ts`): a general practice
  is an adults' or a children's one by its name, else by the register's search words; any other
  outpatient practice the table does not name is an "other specialist practice". Left out:
  ambulance and helicopter bases, the transport dispatch, mobile sampling points, tissue banks,
  research and detention facilities, and a facility whose notice (`UPOZORNENIE`,
  `POZNAMKA_NA_WEB`, `F_Upozornenie_`, `F_Poznámka_`) says it was closed ("zrušené", "ukončená
  činnosť", "mimo prevádzky", but not "nebola zrušená").
- Pharmacies: the type (`TYP_LEKARNE`, `F_typ_lekárne_`): a public pharmacy, a branch, a hospital
  pharmacy open to the public, or a medical device outlet.
- Keys: a pharmacy by its eVÚC number (`SK-BBSK-LEK`, `SK-TTSK-LEK`), a Trnava facility by its
  number (`SK-TTSK`); a Banská Bystrica facility, whose layer numbers providers and not
  facilities, by ten hexadecimal digits of a hash of its provider's number, kind, name and address
  (`SK-BBSK`): the layer's rows of one facility (one per contract at the same address, 120 on
  1 December 2026) share it and are one page, the first row's phone or point completed by the
  others'.
- Read: the name, the kind, the address line (street, postcode, post town), the municipality and
  its code (BBSK's facilities), the district, the point, the first fixed line of the phone field.
  Never read: the professional representative, mobile numbers (`Kontakt_Mobil`, `F_Mobil_`, and a
  mobile number written in the phone field, counted in `counters.mobilesLeftOut`), e-mail
  addresses, the operator, the insurers, the hours, the notices' text and the stand-ins.

### Places

GeoNames' second-level divisions are the 79 districts (`departments`, by their three-digit code,
named without "Okres", GeoNames' `Ĺ` read as `Ľ`), their first-level ones the eight regions
(`regions`, by their NUTS 3 code), its third-level ones the 2,927 municipalities and the city
districts of Bratislava and Košice (`communes`, by the Statistical Office's six-digit code). A
municipality carries the postcodes of the post offices of its name in its district (a numbered
post office, `Zvolen 1`, is its town's; one in a district of one municipality, `Bratislava 1`,
that municipality's). The numbered post offices, and Bratislava and Košice (no municipality of
their own), are other names in the search (`sk-places`). The locator (`sk:locator` in
`directory.meta`) places each facility: by the municipality code its layer gives (BBSK's
facilities), else by its municipality's name in its district, else by its postcode when one
municipality has it. A facility is shown at the layer's point (address precision), else at its
municipality's (city precision).

### Guards

`SK_LIMITS` (`packages/etl/src/guards.ts`): quarantine within 2%, floors of features and pages at
about 30% of each layer (never approvable), at most 10% more or fewer pages or 30% more or fewer
bytes than the last successful run that read the layer (approvable), and 98% of the facilities
placed (approvable). Unchanged layers end the run.

### Measured

A real dry run on 1 December 2026 against the live layers, on a database without Slovak places:
places imported (8 regions, 79 districts, 2,927 municipalities), then 5,252 pages: 2,881 Banská
Bystrica facilities (of 3,256 rows: 211 not places patients go to, 44 closed, 120 second rows of
one facility), 271 Banská Bystrica pharmacies, 1,857 Trnava facilities (of 1,930: 66 left out, 7
closed) and 243 Trnava pharmacies; every one placed (2,881 by code, 2,371 by name), none outside
its register's region, 4,863 at the layer's point, 1,593 with a fixed line (581 mobile numbers
left out), 765 indexable listing pages. No guard tripped. 1,073 Banská Bystrica facility names
and 376 Trnava ones carry a title (`MUDr.`, `MDDr.`, `Mgr.`, `PhDr.`). `etl:place-names --country
sk` gives 1,134 other names to 857 localities. Release tasks `296-sk-open-1` (places),
`296-sk-open-2` (the import, no `approve`: a first run has nothing to compare with) and
`296-sk-open-3` (GeoNames' other names) open the market on deploy, with no `markets` condition.

### Local development

```sh
bun run --cwd packages/etl fixtures:sk                       # regenerate the synthetic fixtures
bun run etl:places --country sk --source-dir packages/etl/fixtures/sk
bun run etl:sk --source-dir packages/etl/fixtures/sk --offline
ETL_TEST_DATABASE_URL=… bun run --cwd packages/etl test     # includes test/sk-integration.test.ts
```

The fixtures (`packages/etl/fixtures/sk`) are synthetic: made-up facilities and pharmacies in the
layers' exact JSON form (`Lekáreň Príklad`, providers from `90001`, Trnava facilities from
`990001`, pharmacies from `99001`), a practice named after the made-up doctor `MUDr. Ján
Príklad`, one dental practice in two rows, an ambulance base and a closed practice, a children's
practice whose only number is a mobile, rows naming the made-up representatives `PharmDr. Mária
Vzorová` and `MUDr. Peter Vzor` with mobile numbers and e-mail addresses no page may show; and
GeoNames' real codes, names and points for one district at least in each region.

## Iceland

`etl:is` builds Iceland's directory (`/is`, in Icelandic) from the Icelandic
Medicines Agency's (Lyfjastofnun) lists of the places it supervises: every
pharmacy and pharmacy branch ("Öll apótek og lyfsölur") and the medical centres
("Læknastöðvar"), issue #294,
[ADR 0002](./adr/0002-multi-country.md#iceland-is). Everything above about roles,
ownership, the outbox and `--approve` applies; this section says what differs.

```sh
bun run etl:places --country is          # once (etl:is does it on its first run), then yearly
bun run etl:is                           # weekly
bun run etl:is --dry-run                 # everything, then roll back
bun run etl:is --approve=<run_id> --source-dir <dir>   # accept a blocked run, on the files it kept
```

An Icelandic page is a **pharmacy, a pharmacy branch, a medical centre or a reviewed public health centre, never a
person**: the lists name the pharmacist who holds each pharmacy's licence, which
is never read. Iceland publishes no comprehensive reusable register of its hospitals, health centres or
health professionals (the Directorate of Health's register of licences,
Starfsleyfaskrá, is searched one person at a time).

The optional `--mapped-health-centres` flag adds the 15 capital-region public health centres
independently matched to the official provider list on 6 December 2026 (#422). Names, public
contact fields and map points come from the pinned OpenStreetMap object versions, under ODbL
1.0. The official list is used only to check identity and location; no official register
fields are copied. The derivative export is `/exports/is-openstreetmap.csv`. Ordinary
weekly runs leave the mapped selection untouched. Changes to the selection require review
and a new release task. The restricted-role baseline of 120 pages and the same-snapshot
dry run of 134 pages passed the default guards: one of the 15 reviewed map objects
matched an existing official address. A subsequent ordinary import retained 134 pages. Offline runs with the flag additionally read
`reviewed-osm-nodes.json`. An official record at the same complete address takes precedence.

### Sources

Verified on 2 December 2026 on the agency's pages. Every credit is printed on
every Icelandic page and on the data sources page (`/is/gogn`), and kept in
`iceland.registries` (`packages/core/src/country/is.ts`).

| File                                  | Distribution                                                                                                                                                        | Terms and credit                                                                                                                                                                                                                                                                                                                                           | Format, rows (2 December 2026)                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `lyfjastofnun-lyfjabudir.json`        | `https://api.serlyfjaskra.is/api/v1/Eftirlit/lyfjabudir`, the API [island.is/s/lyfjastofnun/apotek](https://island.is/s/lyfjastofnun/apotek) reads                  | The agency's legal disclaimer ([Lagalegur fyrirvari](https://island.is/s/lyfjastofnun/lagalegur-fyrirvari), last updated 9 January 2023): "Heimilt er að endurnýta upplýsingar sem koma fram á vefsvæði Lyfjastofnunar svo framarlega sem vísað er í heimildir á viðeigandi undirsíður." Credit: `Heimild: Lyfjastofnun, island.is/s/lyfjastofnun/apotek`. | JSON, 79 pharmacies with 28 branches, 41,841 bytes                |
| `lyfjastofnun-laeknastodvar.json`     | `https://api.serlyfjaskra.is/api/v1/Eftirlit/laeknastodvar`, the API [island.is/s/lyfjastofnun/laeknastodvar](https://island.is/s/lyfjastofnun/laeknastodvar) reads | The same disclaimer. Credit: `Heimild: Lyfjastofnun, island.is/s/lyfjastofnun/laeknastodvar`.                                                                                                                                                                                                                                                              | JSON, 13 medical centres, 4,095 bytes                             |
| `is-geonames.txt`, `is-postcodes.txt` | GeoNames' `IS.zip` extract and postal codes ([download.geonames.org](https://download.geonames.org/export/))                                                        | CC BY 4.0. `GeoNames, geonames.org (CC BY 4.0)`                                                                                                                                                                                                                                                                                                            | 64 second-level divisions, 115 populated places, 195 postal codes |

The permission is not a named licence: it lets anyone reuse the information on
the agency's website when the sources are cited by reference to the relevant
subpages, which the import does on every page (each list's credit names its
page). The agency's logo is never used. The API is undated and answers today's
lists: no edition is compared.

### Kinds and fields

- A pharmacy (`IS_PHARMACY`, kind `lyfjabudin`, "Apótek"), listing `lyfjabudir`;
- a pharmacy branch (lyfjaútibú, `IS_PHARMACY_BRANCH`, kind `lyfjautibuid`,
  "Lyfjaútibú"), from a pharmacy's `utibu` array, in class A (with a pharmacist),
  B or C, listing `lyfjautibu`; its name begins with its pharmacy's;
- a medical centre (læknastöð, `IS_MEDICAL_CENTRE`, kind `laeknastodin`,
  "Læknastöð"), listing `laeknastodvar`, named without its company form
  (`Corpus Medica ehf.` → `Corpus Medica`).

Read: the name, the street (`gotuheiti1`, a branch's `gotuheiti`), the postcode,
the post town (put in the nominative: `203 Kópavogi` → `Kópavogur`), the phone
(its first number, in E.164) and a branch's class. Never read: the
licence-holding pharmacist (`lyfsoluleyfishafi`), the fax, the e-mail address
(often a named person's), the ID numbers (`kennitala`, `rek_Kennitala`), the
operator's details (`rekstraradili`, `rek_*`) and the online-shop flag. An entry
without a name, a postcode or an address is quarantined; one listed twice is
counted in `skipped.duplicate`.

### Identifiers

The lists number nothing, so a place's key is ten hexadecimal digits of the
SHA-256 of its kind and name, compared without case, accents, spaces or
punctuation (`isPlaceKey`), under the scheme of its kind: `IS-APOTEK`,
`IS-UTIBU` or `IS-LAEKNASTOD`. Its page URL ends with a letter for the kind and
the key (`/is/starfsstod/lyfja-hafnarstraeti-a…`, `…-u…`, `…-l…`). A renamed
place gets a new page, as the agency lists it anew. A place missing from two runs
in a row is removed (its page kept if claimed).

### Places and precision

GeoNames' Icelandic extract gives the 62 municipalities (second-level
divisions, by their four-digit National Registry code: `0000` Reykjavík, `6000`
Akureyri) and the populated places; Tálknafjarðarhreppur (`4604`) and Skagabyggð
(`5611`), merged into Vesturbyggð and Húnabyggð in 2024, are read as the
survivors. A municipality's region (landshluti, ISO 3166-2 `IS-1` to `IS-8`) is
the first digit of its code. GeoNames' postal codes give each postcode a point
but no municipality: a postcode belongs to the municipality of the populated
place within 2 km of its point (190 of the 195 codes; the others are rural codes
whose point lies at no town).

A place is placed in its postcode's municipality, else in the one municipality
with a locality of its post town's name, else left out; it is shown at its
postcode's point at city precision (no map pin): the lists give no coordinates.
Iceland writes its own town (`directory.writes_own_town`, migration 0051): a
page, a listing's card and a search result print the post town (`640 Húsavík`,
in Norðurþing) where it is not the municipality's name. Postcodes are three
digits, read as Iceland's on its pages only.

### Guards

- Each list: quarantine within 5%; at least 60 entries and places for the
  pharmacies, 5 for the medical centres (never approvable); at most 15% (the
  pharmacies) or 35% (the medical centres) more or fewer places and 50% more or
  fewer bytes than the last successful run (approvable).
- Placing: at least 95% of the places placed in a municipality (approvable).

### Schedule and monitoring

Every Saturday at 07:00 UTC (`docker/crontab`, after Denmark's; one import at a
time). Unchanged lists end the run after their download (exit 0). Exit codes: 1
failed (either list unreadable), 2 blocked. `ETL_IS_SCHEDULE_ARGS` adds flags.

### Measured run (lists read on 2 December 2026)

A dry run on the live sources, on an empty database: 107 entries in the
pharmacies' list and 13 in the medical centres', 0 quarantined, none skipped;
120 places read (79 pharmacies, 28 branches: 1 of class A, 17 of class B, 10 of
class C; 13 medical centres), 119 placed by their postcode and 1 by its town
(Ólafsfjörður, whose postcode's point lies 4 km from it), none left out; 120
indexable pages, 116 with a phone, 67 listing pages of which 24 indexable.
Places: 8 regions, 62 municipalities, 115 localities and 190 postcodes, 137
other names. Release tasks `294-is-open-1` (the places) and `294-is-open-2` (the
first import, after it) open the market on deploy, with no `markets` condition
(#273).

### Local development

```sh
bun run --cwd packages/etl fixtures:is                       # regenerate the synthetic fixtures
bun run etl:places --country is --source-dir packages/etl/fixtures/is
bun run etl:is --source-dir packages/etl/fixtures/is --offline
ETL_TEST_DATABASE_URL=… bun run --cwd packages/etl test     # includes test/is-integration.test.ts
```

The fixtures (`packages/etl/fixtures/is`) are synthetic: made-up pharmacies,
branches and medical centres in the API's exact shape (`Dæmaapótek Reykjavík 1`,
invented streets and phones), a made-up licence holder, fax, e-mail and ID number
a test checks are never stored, post towns in the dative, an entry without a
postcode and a duplicate; and GeoNames' real codes, names and points for fifteen
municipalities across the eight regions, a merged one included.
