# Named physician coverage audit — 6 December 2026

This is a snapshot of **individual physician pages**, not a count of all pages in the
directory. An establishment can be a doctor's practice without being a physician; a site
can name several doctors without offering one page per doctor. Dentists and other health
professions are counted separately from physicians.

## Result

On 6 December, all 25 imported market homes returned their public registry figures. Four
markets import pages for individual physicians, with **232,107 physician pages** in total:
France (217,661), Austria (10,040), Slovenia (1,773) and Croatia (2,633). None of these
four is demonstrated to contain every practising physician. Latvia also prints GP names on
practice pages, but these are practice pages, not a national individual physician directory.

The other twenty imported markets have establishment/practice lists, not a systematic
individual physician import. This does not prove there are no voluntarily claimed pages;
the public aggregate cannot measure those separately. Seven planned markets still have no
import. Never infer that an imported market's entire medical workforce is listed merely
because its search offers a doctor category.

## Published coverage and official benchmarks

Counts in the first column were read from the public home section titled for the registry
(`section[aria-labelledby="registry-heading"]`). Latest import runs can be checked at
[the public status API](https://apercura.org/api/status/imports); the page counts themselves
are rendered and may lag the import until revalidation (#392). No individual names, addresses or registry rows are included in this report. The French
validation below used an isolated local import of the public sources.

The benchmark is the number of practising physicians in 2024 from
[Eurostat health personnel (hlth_rs_prs2)](https://ec.europa.eu/eurostat/databrowser/view/hlth_rs_prs2/default/table?lang=en),
selected with `unit=NR`, `med_spec=PHYS`, `wstatus=PRACT`, `time=2024` on 6 December 2026.
Slovakia reports professionally active physicians instead (PACT); Spain's number is estimated.
France, Austria and the UK use the newer national sources cited below. Definitions differ:
some include trainees, some exclude them, and the directory requires a public place of care.
The benchmark is **not** an exact count of missing pages or a target to reach by importing
unlicensed data.

| Market                                    | Individual physician pages imported |               Workforce benchmark | Published coverage and next step                                                                                                                                                                                                             |
| ----------------------------------------- | ----------------------------------: | --------------------------------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [France](https://apercura.org/fr)         |                             217,661 |         242,200 (Jan 2026, DREES) | National RPPS, with public placed activity; see the [existing diagnosis](data-import.md#coverage-of-doctors-against-drees-261). Investigate remaining locatable physicians rather than publish private addresses or non-clinical activities. |
| [Austria](https://apercura.org/at)        |                              10,040 | 53,353 (2025, Statistics Austria) | Vienna, Styria, Salzburg only; six Länder have no licensed bulk lists. [Requests](data-requests/at.md).                                                                                                                                      |
| [Slovenia](https://apercura.org/si)       |                               1,773 |                             7,593 | 1,115 family doctors, 329 children's/school doctors, 329 gynaecologists; other specialists await the Medical Chamber's permission. [Requests](data-requests/si.md).                                                                          |
| [Croatia](https://apercura.org/hr)        |                               2,633 |                            15,865 | 2,169 GPs, 240 paediatricians, 224 gynaecologists; specialist care is facilities, not individual people. [Requests](data-requests/hr-hzzo.md).                                                                                               |
| [Latvia](https://apercura.org/lv)         |                Not individual pages |                             6,360 | 293 GP practices naming their GPs; only practices with available public addresses. [Requests](data-requests/lv.md).                                                                                                                          |
| [United Kingdom](https://apercura.org/gb) |                No individual import |               311,945 (2025, GMC) | 7,738 GP practices and other establishments. GMC licence quote pending. [Request](data-requests/README.md#united-kingdom-gmc-licence-quote).                                                                                                 |
| [Germany](https://apercura.org/de)        |                No individual import |                           397,042 | Hospitals and practices, including OSM; KBV/chamber consent pending, Thüringen refused. [Requests](data-requests/de.md).                                                                                                                     |
| [Italy](https://apercura.org/it)          |                No individual import |                           339,256 | Lists of facilities, not the FNOMCeO doctors. [Request](data-requests/it-fnomceo.md).                                                                                                                                                        |
| [Spain](https://apercura.org/es)          |                No individual import |               226,667 (estimated) | REGCESS medical consultation and facility pages. REPS and CGCOM requests pending. [REPS](data-requests/es-reps.md), [CGCOM](data-requests/es-cgcom.md).                                                                                      |
| [Poland](https://apercura.org/pl)         |                No individual import |                           141,193 | RPWDL healthcare entities; individual practices wait for a legal opinion. [Research](data-requests/pl.md).                                                                                                                                   |
| [Netherlands](https://apercura.org/nl)    |                No individual import |                            71,184 | Pharmacy and hospital sites; BIG-register consent pending, no practice addresses in the public register. [Request](data-requests/nl-big-register.md).                                                                                        |
| [Sweden](https://apercura.org/se)         |                No individual import |                            49,240 | 215 health centres and pharmacies. HSA/Inera concerns public units, not physicians; HOSP is not open. [Research](data-requests/se.md), #391.                                                                                                 |
| [Czechia](https://apercura.org/cz)        |                No individual import |                            46,827 | NRPZS places of care, including 5,324 GP establishments; Czech Medical Chamber list requested. [Request](data-requests/cz.md).                                                                                                               |
| [Switzerland](https://apercura.org/ch)    |                No individual import |                            41,929 | Facility lists only. Refdata gave written consent on 4 December (#388); obtain its subscription and actual IHP XML before implementation.                                                                                                    |
| [Belgium](https://apercura.org/be)        |                No individual import |                            39,610 | Regional facilities; INAMI permission and Belgian privacy constraints. [Request](data-requests/be-inami.md).                                                                                                                                 |
| [Norway](https://apercura.org/no)         |                No individual import |                            28,271 | GP offices and other establishments; HPR bulk access gated and onward sharing needs lawful basis. [Research](data-requests/no.md).                                                                                                           |
| [Denmark](https://apercura.org/dk)        |                No individual import |                            27,878 | Pharmacies; SOR request is for organisations, not individual doctors. [Request](data-requests/dk-sor.md).                                                                                                                                    |
| [Slovakia](https://apercura.org/sk)       |                No individual import |    21,403 (professionally active) | Facilities in two regions; six other regional facility extracts requested. [Requests](data-requests/sk-regions.md).                                                                                                                          |
| [Ireland](https://apercura.org/ie)        |                No individual import |                            20,961 | Facilities; Medical Council register re-use request pending. [Request](data-requests/ie-medical-council.md).                                                                                                                                 |
| [Finland](https://apercura.org/fi)        |                No individual import |                            20,351 | Service Catalogue locations; JulkiTerhikki is lookup/permit only. [Research](data-requests/fi.md).                                                                                                                                           |
| [Lithuania](https://apercura.org/lt)      |                No individual import |                            13,487 | VASPVT institution licences, not doctors. [Research](data-requests/lt.md).                                                                                                                                                                   |
| [Cyprus](https://apercura.org/cy)         |                No individual import |                             5,357 | Pharmacies and public health facilities; no re-use licence for named doctors. [Research](data-requests/cy.md).                                                                                                                               |
| [Estonia](https://apercura.org/ee)        |                No individual import |                             4,911 | Provider activity licences and pharmacies; practitioner consent requested. [Request](data-requests/ee-terviseamet.md).                                                                                                                       |
| [Malta](https://apercura.org/mt)          |                No individual import |                             2,606 | Pharmacies; written permission for the Medical Council register pending. [Request](data-requests/mt-medical-council.md).                                                                                                                     |
| [Iceland](https://apercura.org/is)        |                No individual import |                             1,801 | Pharmacies, branches and medical centres; no licensed individual physician export verified. [Import](data-import.md#iceland).                                                                                                                |

Newer national benchmarks: [DREES, 1 January 2026](https://drees.solidarites-sante.gouv.fr/communique-de-presse-jeux-de-donnees/jeux-de-donnees/260702-medecins-supplementaires-en-activite-en-France-au-1er-janvier-2026);
[Statistics Austria, 2025 practising physicians by province](https://www.statistik.at/en/statistics/population-and-society/health/health-care-and-expenditure/health-care-facilities-and-staff);
[GMC Workforce report 2026, 2025 licensed doctors with a revalidation connection](https://www.gmc-uk.org/about/what-we-do-and-why/data-and-research/the-state-of-medical-education-and-practice-in-the-uk/workforce-report).

For context, the French and Austrian page counts are about 90% and 19% of their national
benchmarks respectively, but these are not exact completeness percentages. The French
directory includes some categories outside DREES's field and excludes locums or other physicians
with no public clinical workplace. The Austrian benchmark includes doctors in training while
the open regional lists have their own scopes.

## France: full public-source validation

A fresh isolated import on 6 December ran as the restricted `apercura_etl` role,
with profession 10 only, the current national RPPS, FINESS and Ameli sources,
and no production access. It succeeded with 401,690 distinct RPPS doctor records
and 217,674 indexable physician pages (13 more than the live home at the time
of the audit). There were no invalid RPPS numbers or orphan pages; 26 malformed
Ameli rows were quarantined. No production suppression records were available in
this local database, so its total need not exactly match production.

The directory's active record flag alone is not DREES's definition of practising.
These mutually exclusive counts describe the **imported civilian records**
(category C), not the DREES workforce:

| Imported civilian doctor records                       |       Count |
| ------------------------------------------------------ | ----------: |
| Published, indexable                                   |     213,213 |
| No current activity row in the imported database       |     117,836 |
| Activity but no site                                   |       1,071 |
| Sites exist, but no clinical activity open to patients |      18,776 |
| Clinical site without a resolved commune               |          42 |
| Clinical site in a resolved commune but not indexable  |           0 |
| **Total civilian records**                             | **350,938** |

Another 3,736 category E (students/junior doctors) and 725 category M (military)
records are indexable, explaining the total of 217,674. Ameli's strict practice
placement alone published 1,234 doctors. The 1,793 namesake, 1,519 specialty,
223 unplaced, 127 multi-commune and 37 no-address candidate rejections from
that matcher must not be bypassed by guessing identities or addresses.

For 41 of the 42 civilian doctors with unplaced clinical sites, the [INSEE
2003–2026 commune correspondence table](https://www.insee.fr/fr/information/7671867)
gives exactly one current commune, and its postcode agrees with the registry.
The remaining doctor has no commune code and an ambiguous postcode. The INSEE
table is reusable under [INSEE's Open Licence 2.0 terms](https://www.insee.fr/fr/information/2008466?page=copyright.htm)
(Source: Insee, 19 March 2026); implementation and attribution are tracked in
[#405](https://github.com/apercura-org/apercura/issues/405). This is a concrete
placement gap, not an estimate of every doctor missing from the workforce benchmark.
A repeat nationwide restricted-role physician-only baseline on the same day's source
snapshots (217,680 indexable physicians) and a dry run with the pinned INSEE table
resolved 85 historical site codes and published 41 additional individual physician pages
(217,721 in the local dry run). 122 of 452,644 existing pages changed (0.027%),
none were unpublished. The actual production re-import must retain all configured
professions; the physician-only run measures the placement change, not a safe
production scope. The subsequent full-scope real restricted-role baseline and
dry run passed both guards: 281 historical site code matches and 216 additional
indexable practitioner pages across all configured professions (315 of 824,490
existing pages changed, 0.038%, none unpublished).

## Planned markets without an import

| Market        | Eurostat 2024 practising physicians | Prerequisite                                                                                                                                      |
| ------------- | ----------------------------------: | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Romania       |                              72,647 | CMR re-use request; CNAS lists lack essential practice fields.                                                                                    |
| Greece        |                              65,034 | Legal opinion on medical directory publication and a licensed source.                                                                             |
| Portugal      |                              46,131 | Ordem dos Médicos request.                                                                                                                        |
| Hungary       |                              35,526 | No licensed bulk practitioner source verified.                                                                                                    |
| Bulgaria      |                              30,086 | NZIS request pending.                                                                                                                             |
| Luxembourg    |                               2,768 | Collège médical request pending.                                                                                                                  |
| Liechtenstein |                                 134 | Confirm rights and territorial coverage separately; Swiss Refdata's agreement is not a reason to assume the Swiss market publishes Liechtenstein. |

The market plan and legal basis for each source remain in [ADR 0002](adr/0002-multi-country.md#launch-order)
and the [data-request tracking table](data-requests/README.md). National counts are
independent population statistics, not a licence to use individual records.

## Priorities

1. **Import the licensed Swiss IHP file** (#388), using the actual download schema, active Swiss
   professionals, their public practice town/postcode and matching the written agreement. Do not
   publish helpers or private addresses.
2. **France:** the full public-source validation above found 41 historical-code placements
   supported by INSEE (#405). Improve strict placement without committing real registry data
   or guessing identities and addresses.
3. **Austria:** pursue the six missing Länder and nationwide chamber list; reuse existing
   German-language requests rather than duplicate them. Track answers and archive grants privately.
4. **Largest unserved individual directories:** Germany (KBV/chambers), UK (GMC), Italy (FNOMCeO),
   Spain (REPS/CGCOM), Poland (practice legal review). Requests from 3 December are still pending;
   monitor the deadlines recorded in the tracking table. Where a licence requires payment, review
   the quote and its terms before buying it.
5. Expand individual specialists in Slovenia and Croatia and get full licensed GP practice
   addresses in Latvia. Request exports from other professional registries only under their terms.
   National HSA coverage (#391) is valuable for finding Swedish care units but does **not** close
   Sweden's physician gap.

A market is not complete until a licensed source's exact scope is known; every eligible public
physician is accounted for (published, excluded with an explicit reason, or suppressed); and
reconciliation against its source is tested. A licence, identity, practice location, and opt-out
handling are prerequisites, not things to bypass in pursuit of a count.
