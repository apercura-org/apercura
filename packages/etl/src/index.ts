export const COMMANDS = [
	"etl:fr",
	"etl:at",
	"etl:gb",
	"etl:cz",
	"etl:es",
	"etl:it",
	"etl:de",
	"etl:ch",
	"etl:ee",
	"etl:pl",
	"etl:no",
	"etl:ie",
	"etl:fi",
	"etl:lt",
	"etl:si",
	"etl:cy",
	"etl:lv",
	"etl:se",
	"etl:mt",
	"etl:hr",
	"etl:nl",
	"etl:be",
	"etl:dk",
	"etl:sk",
	"etl:is",
	"etl:places",
	"etl:place-names",
	"etl:postcodes",
	"etl:duty",
	"etl:outbox",
	"etl:release-tasks",
	"etl:source-preflight",
] as const;

export type Command = (typeof COMMANDS)[number];

export const USAGE = `Usage: apercura-etl <command> [flags]

Commands:
  etl:source-preflight --source refdata|refdata-archive|stockholm
                Check an authorized archive, printing metadata only (never import);
                --source-dir reads the archive locally without network or credentials.
  etl:fr        Import French practitioners from the national open data
                (Annuaire Santé, FINESS+, Ameli), geocode, rebuild read models.
  etl:at        Import Austrian doctors and dentists from the Länder open data
                (Vienna, Styria, Salzburg; CC BY 4.0), rebuild read models.
  etl:gb        Import UK GP practices, dental practices, pharmacies, opticians and care
                services from the NHS and the care regulators' open data (ODS, Public
                Health Scotland, BSO, CQC, Care Inspectorate, RQIA; OGL), locate them by
                postcode (Code-Point Open), rebuild read models.
  etl:cz        Import Czech healthcare facilities (practices, pharmacies, home care…)
                from the National Register of Healthcare Providers (NRPZS, ÚZIS;
                CC BY 4.0), placed in RÚIAN's municipalities, rebuild read models.
  etl:es        Import Spanish health centres (hospitals, health centres, practices,
                dental clinics, pharmacies…) from the monthly extracts of REGCESS
                (Ministerio de Sanidad; reuse citing the source and date), placed in
                the IGN's municipalities by INE code, rebuild read models.
  etl:it        Import Italian pharmacies, parapharmacies, hospitals and accredited
                private clinics from the Ministry of Health's open data (IODL 2.0),
                placed in ISTAT's municipalities by code, rebuild read models.
  etl:de        Import German hospitals, psychiatric and children's hospitals,
                rehabilitation clinics (the statistical offices' yearly directory,
                Destatis; reproduction with the source) and the pharmacies of
                Thuringia (CC BY 4.0) and Brandenburg (dl-de/by-2-0), placed in
                GV-ISys's Gemeinden by municipality key, rebuild read models.
  etl:ch        Import Swiss hospitals and clinics (FOPH, Kennzahlen der Schweizer
                Spitäler 2023) and the cantons' open lists of hospitals, nursing homes
                and pharmacies (Bern, Geneva, Basel-Landschaft, Basel-Stadt, Zürich,
                Jura), placed by postcode in the BFS communes, rebuild read models.
  etl:ee        Import Estonian healthcare providers and their activity licences (the
                Health Board's register, MEDRE open data; CC BY-NC-SA 3.0: non-commercial
                use only) and general pharmacies (the State Agency of Medicines' register,
                CC0 1.0), located with the Land Board's addresses (ADS, CC0 1.0), placed in
                EHAK's settlements, rebuild read models.
  etl:pl        Import Polish healthcare establishments (hospitals, clinics, hospices,
                care homes, sanatoria, laboratories…) of the healthcare entities of
                RPWDL (Centrum e-Zdrowia; CC BY 4.0, with the times of production and
                obtaining stated), placed in TERYT's gminas, rebuild read models.
  etl:no        Import Norwegian establishments of care (the Brønnøysund Register
                Centre's Enhetsregisteret, its establishments under health and pharmacy
                industry codes, NLOD 2.0; no sole proprietorships), located with
                Kartverket's addresses (Matrikkelen – Adresse, CC BY 4.0), placed in its
                municipalities, rebuild read models.
  etl:ie        Import Irish pharmacies (the PSI's register), nursing homes (HIQA's
                register of designated centres for older people), and the HSE's
                hospitals and health centres (Health Atlas, March 2020; CC BY 4.0),
                placed by town in the CSO's census towns, rebuild read models.
  etl:fi        Import Finnish public health service locations (health centres,
                hospitals, emergency clinics, dental clinics, maternity and child health
                clinics, mental health, rehabilitation, laboratories) from the Finnish
                Service Catalogue's open API (PTV, DVV; CC0 1.0), placed in Statistics
                Finland's municipalities, rebuild read models.
  etl:lt        Import Lithuanian licensed health-care institutions (hospitals, primary
                care, medical and dental clinics, mental health, rehabilitation,
                nursing, laboratories, optometrists) from VASPVT's licence register
                (data.gov.lt, CC BY 4.0), placed in the Address Register's settlements
                by their address, rebuild read models.
  etl:si        Import Slovenian personal doctors (family doctors, children's and
                school doctors, gynaecologists, dentists) from the health insurer's
                daily lists (ZZZS; CC BY 4.0), with whether each takes new patients,
                placed on the register's streets and settlements (GURS), rebuild
                read models.
  etl:cy        Import Cypriot facilities: the Ministry of Health's open lists on
                data.gov.cy (CC BY 4.0) of private pharmacies (Pharmaceutical
                Services; the pharmacist's name and house telephone are never read),
                state hospitals and state health centres, placed in the municipalities
                and communities, rebuild read models.
  etl:lv        Import Latvian GP practices (the National Health Service's quarterly
                list of GPs, at the Ministry of the Interior's addresses of medical
                institutions), hospitals and pharmacies (the State Agency of
                Medicines' register), all CC0 1.0 on data.gov.lv, placed in the
                address register's towns and parishes (VZD), rebuild read models.
  etl:se        Import Swedish licensed pharmacies (Läkemedelsverket, "Apotek med
                tillstånd", CC BY 4.0) and Västra Götaland's health centres (Vårdval
                vårdcentral, CC0 1.0), placed in SCB's municipalities, rebuild read models.
  etl:mt        Import Maltese community pharmacies from the Medicines Authority's
                register of licensed pharmacies (data.gov.mt; CC BY 4.0), placed by
                their point in the Planning Authority's localities, rebuild read models.
  etl:hr        Import Croatian contracted doctors (family doctors, paediatricians,
                gynaecologists, dentists) from the health insurer's lists (HZZO,
                Otvorena dozvola; the insured-person counts, premises and ownership
                are never read), placed in GeoNames' towns, municipalities and
                settlements, rebuild read models.
  etl:nl        Import Dutch pharmacies (IGJ's register of established pharmacists, CC0
                1.0, one page per site, never a pharmacist) and hospital locations (RIVM,
                VZinfo.nl), located at their BAG address (PDOK's location server, CC0
                1.0, cached) and placed in CBS's municipalities, rebuild read models.
  etl:be        Import Belgian places of care: Flanders' hospitals, psychiatric hospitals,
                care homes, psychiatric care homes, mental-health centres and home nursing
                services (Departement Zorg, Modellicentie voor gratis hergebruik, "Bron:
                VAZG") and Wallonia's care homes (AViQ via the Public Service of Wallonia,
                CC BY 4.0; a home's site at its own address merged into its page; directors'
                and representatives' names never read), at the lists' points, and the
                community health centres paid by the forfait (INAMI/RIZIV's list of the
                maisons médicales, free re-use with the source named; a centre a regional
                list already gives keeps that page), at their municipality's centre, placed
                in GeoNames' municipalities, rebuild read models.
  etl:dk        Import Danish pharmacies and their branches from the Medicines Agency's
                list of the units that dispense prescriptions (Lægemiddelstyrelsen, "Kilde:
                Lægemiddelstyrelsen"; online-only pharmacies left out), placed by their
                postcode in GeoNames' municipalities, rebuild read models.
  etl:is        Import Icelandic pharmacies, pharmacy branches and medical centres from the
                Medicines Agency's lists (Lyfjastofnun's API, "Heimild: Lyfjastofnun"; the
                licence-holding pharmacist, fax and e-mail never read), placed by their
                postcode in GeoNames' municipalities, rebuild read models.
  etl:places   Import regions, departments, communes and arrondissements
  etl:sk        Import Slovak health facilities and pharmacies from the eVÚC registers of
                the two self-governing regions that publish them under an open licence
                (Banská Bystrica, CC BY; Trnava, CC BY 4.0; the professional
                representative, mobile numbers and e-mail addresses are never read),
                placed in GeoNames' municipalities, rebuild read models.
                (geo.api.gouv.fr), or with --country at the Austrian
                Bundesländer and Gemeinden (Statistik Austria), or with --country gb
                the UK regions, local authorities (ONS) and towns (OS Open Names,
                OSNI), or with --country cz the Czech regions, districts,
                municipalities and Prague districts (RÚIAN, ČÚZK), or with --country es
                the Spanish autonomous communities, provinces and municipalities
                (IGN, CC BY 4.0), or with --country it the Italian regions,
                provinces and municipalities (ISTAT boundaries, CC BY 4.0), or with
                --country de the German Länder, Kreise and Gemeinden (GV-ISys,
                Destatis), or with --country ch the Swiss cantons, districts and
                communes (BFS commune register, swisstopo's postcode directory), with
                --country pl the Polish voivodeships, powiats and gminas (TERYT
                TERC, GUS; the gminas' points from PRG's boundaries, GUGiK), with
                --country ee the Estonian counties, municipalities and settlements
                (EHAK units, Maa- ja Ruumiamet), or with --country no the Norwegian
                counties and municipalities (Kartverket), or with --country ie the Irish provinces, counties (Tailte
                Éireann) and census towns (CSO Built Up Areas) with the gazetteer's other
                names, or with --country fi the Finnish regions, wellbeing services counties and
                municipalities (Statistics Finland, CC BY 4.0), or with --country lt the
                Lithuanian counties, municipalities and settlements (Address Register, VĮ
                Registrų centras, CC BY 4.0), or with --country si the Slovenian
                statistical regions and municipalities, and the settlements, postal
                areas and streets that locate the practices (GURS, Register prostorskih
                enot, CC BY 4.0), or with --country cy the Cypriot districts,
                municipalities and communities (CYSTAT's 2021 census, Cyprus Post's
                postcodes), or with --country lv the Latvian statistical regions, state
                cities, municipalities, towns and parishes (VZD address register, CC BY
                4.0), or with --country se the Swedish counties and municipalities (SCB's
                digital boundaries, CC0 1.0), or with --country mt the Maltese regions,
                districts (NSO) and localities (the Planning Authority's local council
                boundaries, CC BY 4.0), or with --country hr the Croatian counties,
                towns, municipalities and Zagreb's city districts, with the settlements
                and postcodes that locate the practices (GeoNames, CC BY 4.0). Run
                once, then yearly.
                boundaries, CC BY 4.0), or with --country nl the Dutch provinces and
                municipalities (CBS's Gebieden in Nederland, CC BY 4.0; their centres from
                PDOK's location server, CC0 1.0), or with --country be the Belgian
                provinces, municipalities (NIS codes), localities and postcodes (GeoNames,
                CC BY 4.0), or with --country dk the Danish regions (as of 2027),
                municipalities, localities and postcodes (GeoNames, CC BY 4.0), or with
                --country sk the Slovak regions, districts and municipalities with their
                postcodes (GeoNames, CC BY 4.0; the Statistical Office's codes), or with
                --country is the Icelandic regions, municipalities, localities and postcodes
                (GeoNames, CC BY 4.0). Run once, then yearly.
  etl:place-names
                Import the other names of a market's places from GeoNames (CC BY 4.0):
                the localities inside its municipalities (Visby, Mölnlycke, Ivalo,
                Jessheim, Oberzeiring, Lampedusa), exonyms (Famagusta) and Cyrillic names
                (Нарва, Рига), which the search finds the place by. --country se, fi, ee,
                lv, lt, cy, nl, be, no, sk, at or it (several, comma separated), after the
                market's places; --source-dir reads <CC>.txt and <CC>-alternatenames.txt (or
                .zip) instead of downloading them. --country fr reads geo.api's former
                communes instead (Berneval-le-Grand in Petit-Caux; --source-dir:
                communes-deleguees.json).
  etl:postcodes Import the point of every postcode of the markets (#366), which the search
                lists the places of care nearest to: GeoNames' postal codes (CC BY 4.0),
                and for Great Britain Code-Point Open's postcode sectors and outward codes
                (OGL). Each code is placed in a place of its market. --country (several,
                comma separated; every market by default), after the markets' places;
                --source-dir reads <CC>.txt (or .zip) and GB-codepoint.csv (or
                codepo_gb.zip) instead of downloading them; --dry-run writes, reports,
                then rolls back.
  etl:duty      Refresh the pharmacies on duty (directory.pharmacy_duty) from each rota
                (Cyprus: the Pharmaceutical Services' rota on data.gov.cy, CC BY 4.0; the
                pharmacist's name and house telephone are never read): the slots from
                yesterday to two weeks ahead replaced in one transaction, matched to the
                pharmacies' pages, those ended more than seven days ago deleted. Hourly,
                under a lock of its own (never the imports'). --source <ids> (default
                every rota: cy-diimereyonta), --source-dir <path> and --offline (local
                files, no network), --as-of YYYY-MM-DD (the day the window is counted
                from), --dry-run, --approve=<run_id> (a blocked run's volume guard, same
                files only). ETL_DUTY=false turns it off. Exit codes: 1 a rota failed,
                2 a rota was blocked (its stored slots kept).
  etl:outbox    Send pending cache invalidations to the web app. --markets nl,be
                (comma separated) first enqueues those markets' tags (market:<cc>):
                their home figures and directory index are expired too.
  etl:release-tasks
                Run the release tasks still pending (packages/etl/src/release-tasks/):
                the one-off data operations a deploy needs, once, in order, under the
                imports' lock, each attempt recorded in directory.release_task_runs and a
                failed one retried by the next run (3 failures; an attempt cut short by
                a redeploy is no failure, 10 at most). --list prints every task's state
                instead. ETL_RELEASE_TASKS=false turns it off. Exit codes:
                1 a task failed, 2 a task was blocked beyond its bound.

Flags (etl:fr):
  --department <code>     Only merge practitioners with an activity in this department (e.g. 75).
  --professions <codes>   Profession codes (default ETL_PROFESSIONS, else 10,40,50,60,70,71,72,73,80,82,91,92,93,94,95,96). Never 99.
  --dry-run               Run everything, report, then roll back.
  --approve=<run_id>      Accept the unusual changes a blocked run reported (same files only).
  --force                 Import even when the source files did not change.
  --source-dir <path>     Read the source files from a directory (fixtures, offline runs).
  --offline               No network: no geocoding, no revalidation calls.
  --no-geocode            Skip geocoder calls (cached results and commune centroids only).
  --work-dir <path>       Where downloads go (default: a temporary directory, removed after).

Flags (etl:at):
  --sources <ids>         Lists to import: wien, stmk, sbg, sbg-zahn (default ETL_AT_SOURCES, else all).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:fr. A list that cannot be fetched or read is left out
                          (exit code 3); the others are imported.

Flags (etl:gb):
  --sources <ids>         Lists to import: ods-gp, ods-branches, ods-dent, ods-pharm, phs-gp,
                          phs-dent, phs-pharm, bso-gp, bso-dent (default ETL_GB_SOURCES, else all).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:at.

Flags (etl:cz):
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:fr. One list: when it cannot be fetched or read the run
                          fails (exit code 1).

Flags (etl:es):
  --sources <ids>         Extracts to import: regcess-c1, regcess-c2, regcess-e (default
                          ETL_ES_SOURCES, else all).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:at.

Flags (etl:it):
  --sources <ids>         Lists to import: farmacie, parafarmacie, posti-letto,
                          piemonte-strutture, piemonte-residenze, bolzano, trento,
                          lombardia-ricoveri, toscana-farmacie, calabria (default
                          ETL_IT_SOURCES, else all).
  --register-coordinates  Keep the lists' coordinates (some come from OpenStreetMap, ODbL);
                          by default a place is located at its municipality's centre.
  --as-of <YYYY-MM-DD>    The day the lists are read for (default: today in Rome).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:at.

Flags (etl:de):
  --sources <ids>         Sources to import: khv (hospitals), rhv (prevention and
                          rehabilitation clinics), apo-th, apo-bb, apo-be (pharmacies),
                          pfl-nw, pfl-be, pfl-bb, pfl-hh, pfl-th (care homes), hos-be,
                          hos-th (hospices) (default ETL_DE_SOURCES, else all).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:at. Unchanged files end the run at once (exit code 0).

Flags (etl:ch):
  --sources <ids>         Lists to import: bag, be-spitaeler, be-heime, ge-hopitaux, ge-ems,
                          ge-pharmacies, bl-apotheken, bl-heime, bs-spitaeler, bs-heime,
                          zh-heime, zh-stadt-heime, ju-institutions (default ETL_CH_SOURCES,
                          else all), or
                          every list but some: -ge-hopitaux,-ge-ems,-ge-pharmacies. A list
                          turned off keeps its rows and is not an error (exit code 0).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:at. Without bag, the cantons' hospitals are not read.

Flags (etl:ee):
  --sources <ids>         Sources to import: medre (the Health Board's providers), apteegid
                          (pharmacies) (default ETL_EE_SOURCES, else both).
  --as-of <YYYY-MM-DD>    The day the licences are read for (default: today in Tallinn).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:at. The ADS address file locates both: without it the
                          run fails (exit code 1).

Flags (etl:pl):
  --as-of <YYYY-MM-DD>    The day the register is read for (default: today in Warsaw).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:fr. One register: when it cannot be fetched or read the
                          run fails (exit code 1).
Flags (etl:cy):
  --sources <ids>         Lists to import: farmakeia, nosokomeia, kentra
                          (default ETL_CY_SOURCES, else all three).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:at. A list that cannot be fetched or read is left out of
                          the run (exit code 3).
Flags (etl:no):
  --sources <ids>         Sources to import: brreg (the register's establishments)
                          (default ETL_NO_SOURCES, else brreg).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:at. The address file locates every establishment:
                          without it the run fails (exit code 1).

Flags (etl:ie):
  --sources <ids>         Lists to import: psi, hiqa, hse-hospitals, hse-health-centres
                          (default ETL_IE_SOURCES, else all), or every list but some:
                          -hse-health-centres. A list turned off keeps its rows (exit code 0).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:at. A list whose terms or licence changed is left out
                          (exit code 3). Without hiqa, the HSE's community hospitals are not read.

Flags (etl:fi):
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:fr. One source: when the catalogue cannot be read the
                          run fails (exit code 1). Without --source-dir, the catalogue's
                          health service locations are fetched from its API into ptv.json.

Flags (etl:lt):
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:fr. One register: when it cannot be fetched or read the
                          run fails (exit code 1). Downloads go one at a time, at least
                          ETL_LT_REQUEST_INTERVAL_MS apart (20 s), with backoff on 429.

Flags (etl:si):
  --sources <ids>         Lists to import: sa (general practices, children's and school
                          dispensaries), gin (women's clinics), zob (dentists) (default
                          ETL_SI_SOURCES, else all three).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:at. --source-dir reads zzzs-sa.xlsx, zzzs-gin.xlsx and
                          zzzs-zob.xlsx (and the places' si-*.json on a first run) instead
                          of the insurer's page.

Flags (etl:lv):
  --sources <ids>         Lists to import: gp (GP practices), hospitals, pharmacies (default
                          ETL_LV_SOURCES, else all).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:at. Unchanged files end the run at once (exit code 0).

Flags (etl:se):
  --sources <ids>         Lists to import: apotek, vardcentraler (default ETL_SE_SOURCES, else
                          both), or every list but some: -vardcentraler. A list turned off keeps
                          its rows (exit code 0).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:at. A list that cannot be read, whose licence changed or
                          whose export is filtered is left out (exit code 3).

Flags (etl:mt):
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:fr. One source: when the register or its catalogue
                          record cannot be read, or its publisher or licence changed, the run
                          fails (exit code 1). --source-dir reads pharmacies.json and
                          catalogue.json (and mt-local-councils.geojson when Malta has no
                          places yet).

  --mapped-health-centres Include the separately reviewed OSM health centres; offline
                          requires reviewed-osm-nodes.json.

Flags (etl:hr):
  --sources <ids>         Lists to import: opca (family medicine), ped (pre-school children),
                          gin (women's health), dent (dentistry) (default ETL_HR_SOURCES,
                          else all four).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:at. --source-dir reads hzzo-opca.xlsx, hzzo-ped.xlsx,
                          hzzo-gin.xlsx and hzzo-dent.xlsx (and the places' hr-geonames.txt,
                          hr-postcodes.txt, hr-places-state.json, hr-dgu-addresses.zip and
                          hr-zagreb-districts.zip on a first run) instead
                          of the insurer's page. A list that cannot be read is left out
                          (exit code 3).

Flags (etl:nl):
  --sources <ids>         Lists to import: apotheken, ziekenhuizen, huisartsenposten (default
                          ETL_NL_SOURCES, else all three).
                          As for etl:at. A list that cannot be read or fails its checks is left
                          out and keeps its rows (exit code 3). --source-dir reads
                          apothekersregister.csv, ziekenhuislocaties.xlsx, huisartsenposten.json
                          (RIVM's map: its table and points), pdok.json (the location
                          server's answers) and, when the Netherlands has no places yet,
                          cbs-gebieden.json and pdok-gemeenten.json.

Flags (etl:be):
  --sources <ids>         Lists to import: vlaanderen, wallonie, inami (default ETL_BE_SOURCES,
                          else all three).
                          As for etl:at. A list that cannot be read or fails its checks is left
                          out and keeps its rows (exit code 3). --source-dir reads
                          vazg-zorgvoorzieningen.json, spw-etab-aines.csv,
                          inami-maisons-medicales.xlsx and, when
                          Belgium has no places yet, be-geonames.txt, be-postcodes.txt and
                          be-places-state.json.

Flags (etl:dk):
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:fr. One source: when the agency's page or its list
                          cannot be read, the run fails (exit code 1). --source-dir reads
                          lmst-apoteker.html (the page, which dates the list) and
                          lmst-receptekspederende-enheder.xlsx (and, when Denmark has no
                          places yet, dk-geonames.txt, dk-postcodes.txt and
                          dk-places-state.json).

Flags (etl:sk):
  --sources <ids>         Layers to import: bbsk-zariadenia, bbsk-lekarne, ttsk-zariadenia,
                          ttsk-lekarne (default ETL_SK_SOURCES, else all four).
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:at. A layer that cannot be read, whose item no longer
                          names its open licence, or that fails its checks is left out and
                          keeps its pages (exit code 3). --source-dir reads, per layer,
                          sk-<id>.json, sk-<id>.layer.json and sk-<id>.item.json and, when
                          Slovakia has no places yet, sk-geonames.txt, sk-postcodes.txt and
                          sk-places-state.json.

Flags (etl:is):
  --dry-run, --approve=<run_id>, --force, --source-dir <path>, --offline, --work-dir <path>
                          As for etl:fr. Two lists: when either cannot be read, the run fails
                          (exit code 1). --source-dir reads lyfjastofnun-lyfjabudir.json and
                          lyfjastofnun-laeknastodvar.json (and, when Iceland has no places
                          yet, is-geonames.txt, is-postcodes.txt and is-places-state.json).
  --mapped-health-centres Include the separately reviewed pinned OSM health centres;
                          --source-dir also reads reviewed-osm-nodes.json.

Environment:
  DATABASE_URL_ETL (or DATABASE_URL), ETL_PROFESSIONS, ETL_ANS_URLS, ETL_AMELI_URL, ETL_AMELI_CDS_URL,
  ETL_FINESS_DATASET_URL, ETL_GEO_API_URL, ETL_GEOCODER_URL, ETL_SOURCE_DIR, ETL_WORK_DIR,
  ETL_AT_SOURCES, ETL_AT_WIEN_URL, ETL_AT_STMK_URL, ETL_AT_SBG_URL, ETL_AT_SBG_ZAHN_URL,
  ETL_AT_PLACES_URL, ETL_AT_POSTCODES_URL, ETL_AT_SOURCE_DIR,
  ETL_GB_SOURCES, ETL_GB_{SOURCE}_URL (ETL_GB_ODS_GP_URL…), ETL_GB_POSTCODES_URL,
  ETL_GB_LAD_LOOKUP_URL, ETL_GB_LAD_BOUNDARIES_URL, ETL_GB_TOWNS_URL, ETL_GB_NI_TOWNS_URL,
  ETL_GB_SOURCE_DIR,
  ETL_CZ_URL, ETL_CZ_PLACES_URL, ETL_CZ_SOURCE_DIR,
  ETL_ES_SOURCES, ETL_ES_C1_URL, ETL_ES_C2_URL, ETL_ES_E_URL, ETL_ES_PLACES_URL,
  ETL_ES_SOURCE_DIR,
  ETL_IT_SOURCES, ETL_IT_FARMACIE_URL, ETL_IT_PARAFARMACIE_URL, ETL_IT_POSTI_LETTO_URL,
  ETL_IT_<ID>_URL (a regional list: ETL_IT_TOSCANA_FARMACIE_URL),
  ETL_IT_PORTAL_URL, ETL_IT_PLACES_URL, ETL_IT_REGISTER_COORDINATES, ETL_IT_SOURCE_DIR,
  ETL_DE_SOURCES, ETL_DE_KHV_URL, ETL_DE_KHV_INDEX_URL, ETL_DE_KHV_MIRROR_URL,
  ETL_DE_APO_TH_URL, ETL_DE_APO_BB_URL, ETL_DE_PLACES_URL, ETL_DE_SOURCE_DIR,
  ETL_CH_SOURCES, ETL_CH_{SOURCE}_URL (ETL_CH_BAG_URL, ETL_CH_ZH_HEIME_URL…),
  ETL_CH_POSTCODES_URL, ETL_CH_COMMUNES_URL, ETL_CH_SOURCE_DIR,
  ETL_EE_SOURCES, ETL_EE_MEDRE_URL, ETL_EE_APTEEGID_URL, ETL_EE_ADS_URL, ETL_EE_PLACES_URL,
  ETL_EE_SOURCE_DIR,
  ETL_PL_URL, ETL_PL_TERC_URL, ETL_PL_PRG_URL, ETL_PL_SOURCE_DIR,
  ETL_NO_SOURCES, ETL_NO_UNDERENHETER_URL, ETL_NO_ENHETER_URL, ETL_NO_ADRESSER_URL,
  ETL_NO_PLACES_URL, ETL_NO_SOURCE_DIR,
  ETL_IE_SOURCES, ETL_IE_{SOURCE}_URL (ETL_IE_PSI_URL, ETL_IE_HSE_HOSPITALS_URL…),
  ETL_IE_COUNTIES_URL, ETL_IE_TOWNS_URL, ETL_IE_PLACENAMES_URL, ETL_IE_SOURCE_DIR,
  ETL_FI_PTV_URL, ETL_FI_PTV_CONCURRENCY, ETL_FI_PLACES_YEAR, ETL_FI_PLACES_MUNICIPALITIES_URL,
  ETL_FI_PLACES_COUNTIES_URL, ETL_FI_PLACES_REGIONS_URL, ETL_FI_SOURCE_DIR,
  ETL_LT_VASPVT_URL, ETL_LT_ADDRESS_URL, ETL_LT_DATASET_PAGE, ETL_LT_REQUEST_INTERVAL_MS,
  ETL_LT_REQUEST_ATTEMPTS, ETL_LT_SOURCE_DIR,
  ETL_SI_SOURCES, ETL_SI_PAGE_URL, ETL_SI_PLACES_URL, ETL_SI_SOURCE_DIR,
  ETL_SK_SOURCES, ETL_SK_{SOURCE}_URL (ETL_SK_BBSK_ZARIADENIA_URL…), ETL_SK_GEONAMES_URL,
  ETL_SK_POSTCODES_URL, ETL_SK_SOURCE_DIR,
  ETL_CY_SOURCES, ETL_CY_FARMAKEIA_URL, ETL_CY_NOSOKOMEIA_URL, ETL_CY_KENTRA_URL,
  ETL_CY_CENSUS_URL, ETL_CY_POSTCODES_URL, ETL_CY_SOURCE_DIR,
  ETL_LV_SOURCES, ETL_LV_NVD_URL, ETL_LV_VKCP_URL, ETL_LV_ZVA_URL, ETL_LV_PORTAL_URL,
  ETL_LV_SOURCE_DIR,
  ETL_SE_SOURCES, ETL_SE_APOTEK_URL, ETL_SE_VARDCENTRALER_URL, ETL_SE_PLACES_URL,
  ETL_SE_PLACES_PAGE_URL, ETL_SE_SOURCE_DIR,
  ETL_MT_PHARMACIES_URL, ETL_MT_CATALOGUE_URL, ETL_MT_PLACES_URL, ETL_MT_SOURCE_DIR,
  ETL_HR_SOURCES, ETL_HR_PAGE_URL, ETL_HR_GEONAMES_URL, ETL_HR_POSTCODES_URL, ETL_HR_SOURCE_DIR,
  ETL_NL_SOURCES, ETL_NL_APOTHEKEN_URL, ETL_NL_APOTHEKEN_PAGE_URL, ETL_NL_ZIEKENHUIZEN_URL,
  ETL_NL_PDOK_URL, ETL_NL_PLACES_TABLE, ETL_NL_SOURCE_DIR,
  ETL_BE_SOURCES, ETL_BE_VLAANDEREN_URL, ETL_BE_WALLONIE_URL, ETL_BE_INAMI_URL,
  ETL_BE_GEONAMES_URL, ETL_BE_POSTCODES_URL, ETL_BE_SOURCE_DIR,
  ETL_DK_PAGE_URL, ETL_DK_LIST_URL, ETL_DK_GEONAMES_URL, ETL_DK_POSTCODES_URL,
  ETL_DK_SOURCE_DIR,
  ETL_IS_PHARMACIES_URL, ETL_IS_MEDICAL_CENTRES_URL, ETL_IS_GEONAMES_URL,
  ETL_IS_POSTCODES_URL, ETL_IS_SOURCE_DIR,
  APP_URL and REVALIDATE_SECRET (cache revalidation).`;

export {
	type AtOptions,
	type BeOptions,
	buildAtOptions,
	buildBeOptions,
	buildChOptions,
	buildCyOptions,
	buildCzOptions,
	buildDeOptions,
	buildDkOptions,
	buildEeOptions,
	buildEsOptions,
	buildFiOptions,
	buildFrOptions,
	buildGbOptions,
	buildHrOptions,
	buildIeOptions,
	buildIsOptions,
	buildItOptions,
	buildLtOptions,
	buildLvOptions,
	buildMtOptions,
	buildNlOptions,
	buildNoOptions,
	buildPlOptions,
	buildSeOptions,
	buildSiOptions,
	buildSkOptions,
	type ChOptions,
	type CyOptions,
	type CzOptions,
	type DeOptions,
	type DkOptions,
	type EeOptions,
	type EsOptions,
	type FiOptions,
	type FrOptions,
	type GbOptions,
	type HrOptions,
	type IeOptions,
	type IsOptions,
	type ItOptions,
	type LtOptions,
	type LvOptions,
	type MtOptions,
	type NlOptions,
	type NoOptions,
	type PlOptions,
	parseArgs,
	type SeOptions,
	type SiOptions,
	type SkOptions,
} from "./config";
export { type AtRunOutcome, runAt } from "./run-at";
export { type BeRunOutcome, runBe } from "./run-be";
export { type ChRunOutcome, runCh } from "./run-ch";
export { type CyRunOutcome, runCy } from "./run-cy";
export { type CzRunOutcome, runCz } from "./run-cz";
export { type DeRunOutcome, runDe } from "./run-de";
export { type DkRunOutcome, runDk } from "./run-dk";
export { type EeRunOutcome, runEe } from "./run-ee";
export { type EsRunOutcome, runEs } from "./run-es";
export { type FiRunOutcome, runFi } from "./run-fi";
export { type RunOutcome, runFr } from "./run-fr";
export { type GbRunOutcome, runGb } from "./run-gb";
export { type HrRunOutcome, runHr } from "./run-hr";
export { type IeRunOutcome, runIe } from "./run-ie";
export { type IsRunOutcome, runIs } from "./run-is";
export { type ItRunOutcome, runIt } from "./run-it";
export { type LtRunOutcome, runLt } from "./run-lt";
export { type LvRunOutcome, runLv } from "./run-lv";
export { type MtRunOutcome, runMt } from "./run-mt";
export { type NlRunOutcome, runNl } from "./run-nl";
export { type NoRunOutcome, runNo } from "./run-no";
export { type PlRunOutcome, runPl } from "./run-pl";
export { runSe, type SeRunOutcome } from "./run-se";
export { runSi, type SiRunOutcome } from "./run-si";
export { runSk, type SkRunOutcome } from "./run-sk";
