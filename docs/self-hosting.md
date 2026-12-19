# Self-hosting

Run all of Apercura on your own machine: the public directory, the open data
import, practitioner accounts and, if you turn it on, online booking. One
Compose file starts everything from one image; the import of one department
takes a few minutes.

| Service      | Role                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------ |
| `postgres`   | PostgreSQL 17 + PostGIS. Creates the database roles on its first start                     |
| `migrate`    | Migrations, then the roles' passwords, then exits. Runs before the app at every `up`       |
| `app`        | The web app (Next.js standalone server), one replica, published on `127.0.0.1:${APP_PORT}` |
| `valkey`     | The app's page cache, in memory only, bounded (`CACHE_MAX_MEMORY`, 1 GB), not published    |
| `scheduler`  | supercronic: `jobs:tick`, cache warm-up (5 min), release tasks (15 min), weekly import     |
| `etl`        | The import, on demand (`docker compose … run --rm etl`)                                    |
| `minio`      | S3-compatible storage for photos and encrypted claim documents (not published on the host) |
| `minio-init` | Creates the private bucket and an access key limited to it, then exits                     |
| `mailpit`    | Profile `dev` only: catches every email, web UI on `127.0.0.1:${MAILPIT_UI_PORT}`          |

The files are in [`docker/`](../docker): `Dockerfile`, `compose.selfhost.yml`,
`compose.app.yml`, `.env.selfhost.example`, the Postgres init script and the
scheduler's `crontab`. `compose.selfhost.yml` includes `compose.app.yml` (the
application stack: `migrate`, `app`, `scheduler`, `etl`, `minio-init`) and adds
the data services (`postgres`, `minio`, `mailpit`; `valkey` is part of the
application stack, it holds nothing that outlives a restart); to run the application
against a database and an S3 storage of your own, see
[External database and S3](#external-database-and-s3). `docker/compose.yml` is
something else: the services of local development.

To run this stack in production on one rented server, behind a Caddy on the
host and deployed from GitHub Actions, follow [deploy-vps.md](./deploy-vps.md)
(directory only: a generic VPS is not an HDS host).

## Health data and HDS

If you install Apercura on hardware you run yourself, for your own patients,
you host your own data. If you hand that server to someone else (a hosting
provider, an IT contractor, a cloud machine), French law requires that
provider to be certified for health data hosting (HDS, article L.1111-8 of the
Code de la santé publique) as soon as online booking is on. An appointment with
a practitioner is health data. Application-level encryption does not change
that obligation.

Apercura itself is not "HDS-certified": software cannot be. Leave
`PUBLIC_HDS_HOST` empty unless the data really is hosted by a certified
provider under an HDS contract; the public pages then name that provider.

With `FEATURE_BOOKING=false` (the default) there is no health data at all: see
[Directory-only mode](#directory-only-mode).

## Prerequisites

- A Linux server, amd64. The official PostGIS image is published for amd64
  only: arm64 machines (Apple Silicon, Ampere) run it emulated, which works but
  makes the import several times slower.
- Docker Engine with Compose v2.24 or later (`compose.selfhost.yml` uses
  `include`).
- 2 vCPU, 4 GB of RAM (the import peaks at about 0.8 GB, plus PostgreSQL and
  the page cache, 1 GB by default: [Page cache](#page-cache)), and 20 GB of disk. The import downloads about 1.2 GB of files into the
  container's temporary folder at each run.
- A domain name and a reverse proxy that terminates TLS (Caddy, nginx,
  Traefik).
- Outgoing HTTPS to `www.data.gouv.fr`, `static.data.gouv.fr`,
  `geo.api.gouv.fr` and `data.geopf.fr` (the open data sources), and an SMTP
  provider for email.
- Optional: [Bun](https://bun.sh) 1.4 to generate the secrets with
  `bun run keys:generate`. The image can print them too.

## Start

```sh
git clone https://github.com/apercura-org/apercura.git
cd apercura
cp docker/.env.selfhost.example docker/.env.selfhost
chmod 600 docker/.env.selfhost
```

Fill in `docker/.env.selfhost`:

1. `APP_URL`: the public origin, e.g. `https://annuaire.example.org`.
2. The secrets. `bun run keys:generate` prints `ENCRYPTION_KEYS`,
   `ENCRYPTION_ACTIVE_KEY`, `BLIND_INDEX_KEY`, `BETTER_AUTH_SECRET`,
   `RATE_LIMIT_KEY`, `ALTCHA_HMAC_KEY`, `REVALIDATE_SECRET` and `JOBS_SECRET`
   (and, commented out, the keys of [Web Push](#notifications)).
   Without Bun, build the image first (step below) and run
   `docker run --rm apercura:local keys`, which prints the same eight.
3. The passwords of `POSTGRES_PASSWORD`, `APERCURA_APP_DB_PASSWORD`,
   `APERCURA_ETL_DB_PASSWORD`, `MINIO_ROOT_PASSWORD` and
   `S3_SECRET_ACCESS_KEY`. They end up in connection URLs: letters and digits
   only, e.g. `openssl rand -hex 24` for each.
4. `SMTP_URL` and `MAIL_FROM` for your email provider.
5. The publisher and the host the legal pages must name (legal notice, privacy policy,
   terms): `LEGAL_PUBLISHER_NAME`, `LEGAL_PUBLISHER_LEGAL_FORM`, `LEGAL_PUBLISHER_ADDRESS`,
   `LEGAL_PUBLISHER_PHONE`, `LEGAL_PUBLISHER_REGISTRATION`, `LEGAL_PUBLICATION_DIRECTOR`,
   `LEGAL_CONTACT_EMAIL`, `LEGAL_HOST_NAME`, `LEGAL_HOST_ADDRESS`, `LEGAL_HOST_PHONE`,
   `LEGAL_SMTP_PROVIDER`, `LEGAL_EFFECTIVE_DATE` (and `LEGAL_DPO_CONTACT` with booking on).
   The app refuses to start without them; add them to `docker/.env.selfhost` by hand. They are
   your own organization's details: the texts around them are drafts to have reviewed for
   your situation.

Every variable is described in [configuration.md](./configuration.md). Then
build and start:

```sh
docker compose -f docker/compose.selfhost.yml --env-file docker/.env.selfhost up -d --build
```

To save typing, the examples below use an alias:

```sh
alias apercura-compose='docker compose -f docker/compose.selfhost.yml --env-file docker/.env.selfhost'
apercura-compose ps
curl -s http://127.0.0.1:3000/api/health      # {"status":"ok"}
```

`/api/health` answers 200 when the app runs and reaches its database, 503
otherwise, without any detail. The image's own Docker health check uses it.

Start-up order: `migrate` and `minio-init` start with the database and MinIO and
wait for them (`migrate` retries for up to `DATABASE_WAIT_SECONDS`, 120 by
default, and logs `Waiting for the database …`), then the app and the scheduler
start. Compose cannot make the included application stack depend on the health
checks of this file's services; the retries replace them.

To try the stack without an SMTP provider, add `--profile dev` to `up` and set
`SMTP_ALLOW_INSECURE=true` in `docker/.env.selfhost` (Mailpit offers no TLS, and the app
otherwise refuses to start: production sends mail over TLS only). Mailpit then receives every
email (sign-up codes, booking confirmations) and shows them on `http://127.0.0.1:8025`. Never
use it in production: nothing is delivered. With a real provider, remove
`SMTP_ALLOW_INSECURE` and use `smtps://` or an `smtp://` server with STARTTLS.

The scheduler purges both access logs after a year (`AUDIT_LOG_RETENTION_MONTHS`) with the
`apercura_jobs` role, which may only call that purge: set `APERCURA_JOBS_DB_PASSWORD`. On an
existing volume too: `apercura-compose up -d` reruns `migrate`, which gives the role its login
and password. Without it the purge is skipped with a warning.

The database roles' passwords are applied twice: by `docker/postgres/10-apercura-roles.sh` when
the volume is first created, and by `migrate` after the migrations on every `up`
(`ALTER ROLE … WITH LOGIN PASSWORD …` for each `APERCURA_*_DB_PASSWORD` set). The init script
is a convenience: on a database without it, the migrations create the missing roles without
login and `migrate` then gives them theirs. An empty
variable leaves its role as it is: `migrate` never turns a role's login off, so a role you
enabled by hand keeps working; disable one with `ALTER ROLE … NOLOGIN` in `psql`. Passwords
are never logged.

## First import

The directory is empty until the first import. Start with one department:

```sh
apercura-compose run --rm etl --department 75
```

It downloads the national files (Annuaire Santé, FINESS+, Ameli, all under
the Licence Ouverte 2.0), imports the communes on the first run, then merges
the practitioners with a structure in that department. Paris took about
6 minutes (2.5 of them downloading) on a laptop. Then all of France, when you are ready:

```sh
apercura-compose run --rm etl
```

The import exits with `0` (succeeded or skipped because nothing changed), `1`
(failed) or `2` (blocked by a circuit breaker; read `etl_runs.guards`, then
rerun with `--approve=<run_id>`). Every flag is in
[data-import.md](./data-import.md); `apercura-compose run --rm etl --help`
lists them.

The scheduler reruns the import every Monday at 03:00 UTC. Set
`ETL_SCHEDULE_ARGS=--department 75` to keep it to one department, and follow
it with `apercura-compose logs -f scheduler`.

Austria (`/at`) has its own import, from the Vienna, Styria and Salzburg open
data (CC BY 4.0, about 10,400 doctors and dentists, a few seconds):

```sh
apercura-compose run --rm --entrypoint "apercura etl:at" etl
```

It imports the Austrian Gemeinden on its first run. The scheduler reruns it
every Monday at 05:30 UTC (`ETL_AT_SCHEDULE_ARGS=--sources wien` keeps it to
some lists). Exit code `3` means it imported, but left out a list it could not
fetch or read ([data-import.md](./data-import.md#austria)).

The United Kingdom (`/gb`) has its own import, from the NHS organisation data of
England and Wales (ODS), Scotland (Public Health Scotland) and Northern Ireland
(BSO), under the Open Government Licence (about 31,000 GP practices, dental
practices and pharmacies):

```sh
apercura-compose run --rm --entrypoint "apercura etl:gb" etl
```

Its first run imports the UK's places (OS Open Names, about 100 MB, a few
minutes). The scheduler reruns it every Monday at 06:30 UTC
(`ETL_GB_SCHEDULE_ARGS=--sources ods-gp` keeps it to some lists); exit code `3`
as for Austria ([data-import.md](./data-import.md#united-kingdom)).

Czechia (`/cz`) has its own import, from the National Register of Healthcare
Providers (NRPZS, ÚZIS ČR, CC BY 4.0, about 33,000 places of care):

```sh
apercura-compose run --rm --entrypoint "apercura etl:cz" etl
```

Its first run imports the Czech regions, districts and municipalities (RÚIAN,
about 5 MB, a few seconds). The scheduler reruns it every Monday at 07:30 UTC
and skips an unchanged export (`ETL_CZ_SCHEDULE_ARGS` adds flags); one list
only, so it exits `1` when the export cannot be read
([data-import.md](./data-import.md#czechia)).

Spain (`/es`) has its own import, from the monthly extracts of the General
Register of health centres (REGCESS, Ministerio de Sanidad, about 115,000
centres):

```sh
apercura-compose run --rm --entrypoint "apercura etl:es" etl
```

Its first run imports the Spanish communities, provinces and municipalities
(the IGN's API, about 30 MB of JSON, under a minute). The scheduler reruns it
every Monday at 08:30 UTC and skips unchanged extracts (`ETL_ES_SCHEDULE_ARGS`
narrows it, e.g. `--sources regcess-e`); exit code `3` when an extract was left
out, as for Austria ([data-import.md](./data-import.md#spain)). It also reads six
regional lists of points and asks CartoCiudad (the IGN's geocoder) for the other
addresses: the first time, some 64,000 of them, for about three hours, cached as
they come (a stopped run goes on where it was); afterwards only new or changed
addresses. `--geocode-limit <n>` spreads that first run over several.

Italy (`/it`) has its own import, from the open data of the Ministry of Health
(IODL 2.0, about 29,000 pharmacies, parapharmacies, hospitals and accredited
clinics). Import the places first, then dry-run it once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country it
apercura-compose run --rm --entrypoint "apercura etl:it" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:it" etl
```

The places are ISTAT's regions, provinces and municipalities (CC BY 4.0, about
10 MB; the first `etl:it` imports them too); rerun `etl:places --country it`
each January. The scheduler reruns the import every Monday at 09:30 UTC
(`ETL_IT_SCHEDULE_ARGS=--sources farmacie` keeps it to some lists); exit code
`3` as for Austria. Every place is located at its municipality's point:
`ETL_IT_REGISTER_COORDINATES=1` keeps the lists' own coordinates, some of which
come from OpenStreetMap ([data-import.md](./data-import.md#italy)).

Germany (`/de`) has its own import, from the statistical offices' yearly
directory of hospitals and of prevention and rehabilitation clinics (Destatis,
about 3,800 facilities), the pharmacy lists of Thuringia, Brandenburg and Berlin
(about 1,700), the care homes' and hospices' lists of five Länder (about 3,350) and the
doctors', dentists', psychotherapists' and physiotherapists' practices OpenStreetMap maps
(about 68,000, ODbL, read from the public Overpass API in some 20 minutes: `ETL_DE_OSM_URL`
points it at your own Overpass server):

```sh
apercura-compose run --rm --entrypoint "apercura etl:de" etl
```

Its first run imports the German Länder, Kreise and Gemeinden (Destatis's
GV-ISys, a 2 MB workbook, a few seconds). The scheduler reruns it on the 2nd of
every month at 22:30 UTC; unchanged files end the run after their download
(`ETL_DE_SCHEDULE_ARGS` narrows it, e.g. `--sources khv,rhv`); exit code `3`
when a source was left out ([data-import.md](./data-import.md#germany)).

Switzerland (`/ch`, `/ch-fr`, `/ch-it`) has its own import, from the FOPH's
hospital figures and the cantons' open lists (about 1,400 hospitals and clinic
sites, nursing homes and pharmacies). Import the places first, then dry-run it
once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country ch
apercura-compose run --rm --entrypoint "apercura etl:ch" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:ch" etl
```

The places are the BFS commune register's cantons, districts and communes and
swisstopo's postcode directory (the first `etl:ch` imports them too); rerun
`etl:places --country ch` each January. The scheduler reruns the import on the
3rd of each month at 22:30 UTC (`ETL_CH_SCHEDULE_ARGS=--sources zh-heime` keeps
it to some lists, `ETL_CH_SCHEDULE_ARGS=--sources -ge-hopitaux,-ge-ems,-ge-pharmacies`
runs every list but Geneva's, which keep their rows); exit code `3` as for Austria
([data-import.md](./data-import.md#turning-a-list-off)).

Estonia (`/ee`) has its own import, from the Health Board's register of
healthcare providers and their activity licences (about 1,500 providers and
2,300 places of activity) and the State Agency of Medicines' register of
pharmacies (about 470):

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country ee
apercura-compose run --rm --entrypoint "apercura etl:ee" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:ee" etl
```

The places are the Land and Spatial Development Board's counties, municipalities
and settlements (a 17 MB shapefile; the first `etl:ee` imports them too); each run
also reads the Board's address file (30 MB) to locate the places. The scheduler
reruns the import every Thursday at 03:30 UTC (`ETL_EE_SCHEDULE_ARGS=--sources
apteegid` keeps it to the pharmacies); exit code `3` when a source was left out
([data-import.md](./data-import.md#estonia)).

### Estonia: non-commercial data

The Health Board publishes its register under **CC BY-NC-SA 3.0**: it may be
republished with its attribution, under the same licence, and **not for a
commercial purpose**. Apercura's own instance is free, without ads, paid ranking
or paid features, which is why it republishes it. An operator whose instance has
a commercial purpose (a paid service, advertising, a business's lead generation)
must not import the Health Board's data: leave `etl:ee` out of the schedule, or
run it with `ETL_EE_SOURCES=apteegid` (the State Agency of Medicines' pharmacies
are CC0 1.0). Whoever imports it republishes it under CC BY-NC-SA 3.0 and keeps
the attribution the pages print.

Poland (`/pl`) has its own import, from RPWDL, the register of entities
performing medical activity (Centrum e-Zdrowia, daily, about 34,000 healthcare
establishments: hospitals, clinics, hospices, care homes, sanatoria,
laboratories). Import the places first, then dry-run it once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country pl
apercura-compose run --rm --entrypoint "apercura etl:pl" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:pl" etl
```

The places are TERYT's voivodeships, powiats and gminas (GUS, a small file
served by eTERYT's download form) with each gmina's interior point computed from
GUGiK's State Register of Boundaries (a 380 MB archive, read once; the first
`etl:pl` imports them too); rerun `etl:places --country pl` each January. The
scheduler reruns the import every Tuesday at 04:30 UTC, when no other import
runs; an unchanged export is skipped (`ETL_PL_SCHEDULE_ARGS` adds flags). One
register: exit code `1` when it cannot be fetched or read, the pages staying as
they are ([data-import.md](./data-import.md#poland)).
Norway (`/no`) has its own import, from the Brønnøysund Register Centre's
register of legal entities (about 5,800 establishments of care: hospitals, GP
offices, emergency clinics, specialists, dental clinics, nursing homes and
pharmacies; NLOD 2.0, no sole proprietorship):

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country no
apercura-compose run --rm --entrypoint "apercura etl:no" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:no" etl
```

The places are Kartverket's counties and municipalities (270 kB; the first
`etl:no` imports them too). Each run downloads the register's full files of
establishments and entities (62 and 155 MB) and Kartverket's national address
file (152 MB, 813 MB inflated and streamed), about 370 MB in all: give the work
directory (`ETL_WORK_DIR`) the room. The scheduler reruns the import every Friday
at 03:30 UTC; a file that cannot be fetched or read fails the run (exit code
`1`) and leaves the pages as they are ([data-import.md](./data-import.md#norway)).
Cyprus (`/cy`) has its own import, from the Ministry of Health's lists on
data.gov.cy (about 700 facilities: private pharmacies, state hospitals and state
health centres; CC BY 4.0, the pharmacist each pharmacy is listed under never
read):

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country cy
apercura-compose run --rm --entrypoint "apercura etl:cy" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:cy" etl
```

The places are CYSTAT's 2021 census municipalities and communities (a 28 kB
answer of its PxWeb API) with Cyprus Post's postcodes and centres (a 240 kB
workbook); the first `etl:cy` imports them too. Each run downloads the three
lists, about 130 kB in all. The scheduler reruns the import on the 5th of every
month at 22:30 UTC; unchanged lists are skipped (`ETL_CY_SCHEDULE_ARGS` adds
flags). A list that cannot be fetched or read is left out of the run and keeps
its pages (exit code `3`) ([data-import.md](./data-import.md#cyprus)).

The scheduler also refreshes Cyprus's rota of pharmacies on duty every hour, at
minute 17 (`etl:duty`: five district files, about 800 kB, CC BY 4.0, the
pharmacist's names and house telephone never read). It runs under a lock of its
own, so it never waits for an import; it writes `directory.pharmacy_duty` only
and touches no page. It needs the Cypriot places, and links a slot to a
pharmacy's page once `etl:cy` has run. A rota that cannot be read fails the run
(exit code `1`) and one a guard holds back is blocked (exit code `2`); either
way the slots stored stay. `ETL_DUTY=false` turns it off,
`ETL_DUTY_SCHEDULE_ARGS` adds flags
([data-import.md](./data-import.md#on-duty-pharmacies-every-market)):

```sh
apercura-compose run --rm --entrypoint "apercura etl:duty" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:duty" etl
```

Ireland (`/ie`) has its own import, from the PSI's register of pharmacies,
HIQA's register of nursing homes and the HSE's hospitals and health centres
(about 3,600 facilities). Import the places first, then dry-run it once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country ie
apercura-compose run --rm --entrypoint "apercura etl:ie" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:ie" etl
```

The places are Tailte Éireann's counties and the CSO's Census 2022 towns, with
the gazetteer's other names of each town (the first `etl:ie` imports them too);
rerun `etl:places --country ie` after a census. The scheduler reruns the import
every Thursday at 20:30 UTC (`ETL_IE_SCHEDULE_ARGS=--sources psi,hiqa` keeps it
to some lists); exit code `3` when a list was left out, or its terms or licence
changed ([data-import.md](./data-import.md#ireland)).

Finland (`/fi`) has its own import, from the Finnish Service Catalogue
(Suomi.fi-palvelutietovaranto, DVV, CC0 1.0): about 3,750 public health service
locations of the wellbeing services counties, Helsinki, Åland and the other public
organisers. It reads the catalogue's open API (about 300 requests, four at a time,
about 13 minutes) into a snapshot. Import the places first, then dry-run it once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country fi
apercura-compose run --rm --entrypoint "apercura etl:fi" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:fi" etl
```

The places are Statistics Finland's regions, wellbeing services counties and
municipalities (CC BY 4.0, three small files; the first `etl:fi` imports them
too); rerun `etl:places --country fi` each January. The scheduler reruns the
import every Thursday at 05:30 UTC (`ETL_FI_SCHEDULE_ARGS` adds flags). One
source: exit code `1` when the catalogue cannot be read, the pages staying as they
are. A blocked run keeps its snapshot: approve it with `--approve=<id>
--source-dir <dir>`, the directory the run names
([data-import.md](./data-import.md#finland)). The catalogue's API version 11, the
one read without a key, is switched off in April 2027.

Lithuania (`/lt`) has its own import, from VASPVT's licence register of health-care institutions
(about 6,200 activity addresses of hospitals, clinics, dental clinics and other institutions).
data.gov.lt limits the request rate, so the import waits at least 20 seconds between requests
(`ETL_LT_REQUEST_INTERVAL_MS`) and a run takes about four minutes. Import the places first (about
120 MB of settlement boundaries from the Address Register), then dry-run it once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country lt
apercura-compose run --rm --entrypoint "apercura etl:lt" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:lt" etl
```

Rerun `etl:places --country lt` each January. The scheduler reruns the import every Tuesday at
03:30 UTC, an hour before Poland's (`ETL_LT_SCHEDULE_ARGS` passes it flags); it fails with exit
code `1`, keeping the pages, when the register cannot be read or its page no longer names CC BY
4.0, and exit code `2` means a guard blocked it (`--approve`)
([data-import.md](./data-import.md#lithuania)).

Slovenia (`/si`) has its own import, from the health insurer's daily lists of
the doctors who can be chosen as a personal doctor (ZZZS, CC BY 4.0, about
2,900 family doctors, children's and school doctors, gynaecologists and
dentists). Import the places first, then dry-run it once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country si
apercura-compose run --rm --entrypoint "apercura etl:si" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:si" etl
```

The places are GURS's Register of Spatial Units (CC BY 4.0, about 25 MB
downloaded once; the first `etl:si` imports them too): the statistical regions
and municipalities, and a locator of settlements, postal areas and streets kept
in the database; rerun `etl:places --country si` once a year. The scheduler
reruns the import every Wednesday at 05:30 UTC (`ETL_SI_SCHEDULE_ARGS=--sources sa,zob`
keeps it to some lists); exit code `3` as for Austria
([data-import.md](./data-import.md#slovenia)).

Croatia (`/hr`) has its own import, from the health insurer's lists of the
doctors it contracts in primary care (HZZO, under its Otvorena dozvola, about
4,700 family doctors, paediatricians, gynaecologists and dentists). Import the
places first, then dry-run it once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country hr
apercura-compose run --rm --entrypoint "apercura etl:hr" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:hr" etl
```

The places are GeoNames' (CC BY 4.0, about 1.5 MB downloaded once; the first
`etl:hr` imports them too): the counties, the towns and municipalities and
Zagreb's city districts, and a locator of settlements and postcodes kept in the
database; rerun `etl:places --country hr` once a year. The scheduler reruns the
import every Sunday at 04:30 UTC (`ETL_HR_SCHEDULE_ARGS=--sources opca,dent`
keeps it to some lists); exit code `3` as for Austria
([data-import.md](./data-import.md#croatia)).

Latvia (`/lv`) has its own import, from three CC0 lists of data.gov.lv: the
National Health Service's GP practices (with the Ministry of the Interior's
addresses), the hospitals of that list and the State Agency of Medicines'
pharmacies (about 1,200 pages). Import the places first, then dry-run it once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country lv
apercura-compose run --rm --entrypoint "apercura etl:lv" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:lv" etl
```

The places are the State Land Service's address register (the first `etl:lv`
imports them too); rerun `etl:places --country lv` each January, or after a
territorial reform. The scheduler reruns the import every Saturday at 04:30 UTC
(`ETL_LV_SCHEDULE_ARGS=--sources pharmacies` keeps it to some lists); exit code
`3` when a list was left out ([data-import.md](./data-import.md#latvia)).

Sweden (`/se`) has its own import, from Läkemedelsverket's register of licensed
pharmacies and Västra Götalandsregionen's health centres (about 1,650
facilities). Import the places first, then dry-run it once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country se
apercura-compose run --rm --entrypoint "apercura etl:se" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:se" etl
```

The places are SCB's 21 counties and 290 municipalities (the first `etl:se`
imports them too). The scheduler reruns the import every Saturday at 05:30 UTC
(`ETL_SE_SCHEDULE_ARGS=--sources apotek` keeps it to the pharmacies); exit code
`3` when a list was left out, or its licence changed
([data-import.md](./data-import.md#sweden)).

Malta (`/mt`) has its own import, from the Medicines Authority's register of
licensed pharmacies on data.gov.mt (CC BY 4.0): about 240 community pharmacies.
Import the places first, then dry-run it once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country mt
apercura-compose run --rm --entrypoint "apercura etl:mt" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:mt" etl
```

The places are the NSO's regions and districts and the 68 localities with the
Planning Authority's boundaries (CC BY 4.0, one 4.6 MB file; the first `etl:mt`
imports them too). The scheduler reruns the import every Friday at 05:30 UTC
(`ETL_MT_SCHEDULE_ARGS` adds flags). One source: exit code `1` when the register
cannot be read, or its publisher or licence changed, the pages staying as they are
([data-import.md](./data-import.md#malta)).

The Netherlands (`/nl`) has its own import, from the Health and Youth Care
Inspectorate's register of established pharmacists (CC0 1.0) and RIVM's hospital
locations (VZinfo.nl): about 2,200 pharmacies, hospitals and outpatient clinics,
located at their BAG address through PDOK's location server. Import the places
first, then dry-run it once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country nl
apercura-compose run --rm --entrypoint "apercura etl:nl" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:nl" etl
apercura-compose run --rm --entrypoint "apercura etl:place-names" etl --country nl
```

The places are CBS's 12 provinces and 342 municipalities (CC BY 4.0) with PDOK's
municipal centres (the first `etl:nl` imports them too). The first run asks PDOK
for about 2,000 addresses (under a minute) and caches the answers; later runs ask
only for new ones. The scheduler reruns the import every Sunday at 05:30 UTC
(`ETL_NL_SCHEDULE_ARGS` adds flags); exit code `3` when a list was left out
([data-import.md](./data-import.md#the-netherlands)).

Belgium (`/be` in Dutch, `/be-fr` in French) has its own import, from Flanders'
care facilities recognised by the Department of Care (Modellicentie voor gratis
hergebruik, "Bron: VAZG") and Wallonia's care homes (AViQ via the Public Service
of Wallonia, CC BY 4.0): about 1,700 hospitals, care homes, mental-health centres
and home nursing services, each at the point its list gives. Import the places first, then
dry-run it once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country be
apercura-compose run --rm --entrypoint "apercura etl:be" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:be" etl
apercura-compose run --rm --entrypoint "apercura etl:place-names" etl --country be
```

The same import reads INAMI/RIZIV's list of the maisons médicales paid by the forfait
(the community health centres of the three regions; INAMI's information is "libres de
droit … moyennant mention de la source"), each at its municipality's centre, since the
list gives no point.

The places are GeoNames' 10 provinces, the Brussels-Capital Region and the 565
municipalities of 2025 with their postcodes (CC BY 4.0; the first `etl:be` imports
them too). The scheduler reruns the import on the first Sunday of the month at
06:30 UTC (`ETL_BE_SCHEDULE_ARGS` adds flags); exit code `3` when a list was left
out ([data-import.md](./data-import.md#belgium)).

Denmark (`/dk`, in Danish) has its own import, from the Danish Medicines Agency's
list of the units that dispense prescriptions, reused under the agency's permission
with "Kilde: Lægemiddelstyrelsen" on every page: about 540 pharmacies and their
branches, each at its postcode's point (the list gives no coordinates). Import the
places first, then dry-run it once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country dk
apercura-compose run --rm --entrypoint "apercura etl:dk" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:dk" etl
```

The places are GeoNames' regions (in their shape of 2027), the 98 municipalities,
their localities and postcodes (CC BY 4.0; the first `etl:dk` imports them too).
The scheduler reruns the import every Saturday at 06:30 UTC
(`ETL_DK_SCHEDULE_ARGS` adds flags); exit code `1` when the list cannot be read
([data-import.md](./data-import.md#denmark)).

Slovakia (`/sk`, in Slovak) has its own import, from the eVÚC registers of the two
self-governing regions that publish them under an open licence (Banská Bystrica, CC
BY; Trnava, CC BY 4.0): about 5,250 health facilities and pharmacies, each at the
point its layer gives. The six other regions are not covered yet. Import the places
first, then dry-run it once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country sk
apercura-compose run --rm --entrypoint "apercura etl:sk" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:sk" etl
apercura-compose run --rm --entrypoint "apercura etl:place-names" etl --country sk
```

The places are GeoNames' 8 regions, 79 districts and 2,927 municipalities with their
postcodes (CC BY 4.0; the first `etl:sk` imports them too). The scheduler reruns the
import every Wednesday at 06:30 UTC (`ETL_SK_SCHEDULE_ARGS` adds flags); exit code `3`
when a layer was left out, its item no longer naming an open licence included
([data-import.md](./data-import.md#slovakia)).

Iceland (`/is`, in Icelandic) has its own import, from the Icelandic Medicines
Agency's lists of pharmacies and of medical centres, read from its public API and
reused under its legal disclaimer with "Heimild: Lyfjastofnun" and the list's page on
every page: about 120 pharmacies, branches and medical centres, each at its
postcode's point (the lists give no coordinates). Import the places first, then
dry-run it once:

```sh
apercura-compose run --rm --entrypoint "apercura etl:places" etl --country is
apercura-compose run --rm --entrypoint "apercura etl:is" etl --dry-run
apercura-compose run --rm --entrypoint "apercura etl:is" etl
```

The places are GeoNames' 62 municipalities in the eight regions, their localities
and postcodes (CC BY 4.0; the first `etl:is` imports them too). The scheduler reruns
the import every Saturday at 07:00 UTC (`ETL_IS_SCHEDULE_ARGS` adds flags); exit code
`1` when a list cannot be read ([data-import.md](./data-import.md#iceland)).

## Scheduled jobs

The `scheduler` service runs [`docker/crontab`](../docker/crontab) with
supercronic: `jobs:tick` every 5 minutes (expirations, reminders, the email
outbox, notifications, next free slots, purges of patient data and claim documents, retention,
expired rate-limit counters), the cache warm-up and the release tasks (below), and the weekly import. Each sub-job holds a Postgres advisory lock, so a slow run never
overlaps the next. To run them by hand:

```sh
apercura-compose exec scheduler apercura jobs:tick
apercura-compose exec scheduler apercura jobs:tick outbox
```

The jobs refresh cached practitioner pages through `APP_URL/api/revalidate`:
the scheduler must be able to reach the public URL. If your server cannot reach
its own public name (no hairpin NAT), add an `extra_hosts` entry pointing the
name to the host, e.g. `annuaire.example.org:host-gateway`, in an override file
(`docker/compose.vps.yml` does it from `APP_HOST`, see [deploy-vps.md](./deploy-vps.md)).
The import sends its tags straight to `http://app:3000` instead.

### Release tasks

Some releases need a one-off data operation once they are deployed: a forced
re-import after a change of how a market's lists are read, a new market's
first import, the places' other names. They are listed in
[`packages/etl/src/release-tasks/`](../packages/etl/src/release-tasks/), one
file per task, and the scheduler runs the pending ones every 15 minutes
(`apercura etl:release-tasks`). Each task runs once, in order, and the result
is recorded in `directory.release_task_runs`. When nothing is pending, the run
is one query. Your instance gets the same tasks as the project's own:

- A task that re-imports a market is **skipped** when your database has no
  places of that market. It is recorded as skipped and never runs later.
- A task that opens a new market runs everywhere, as the scheduler's weekly
  import of that market would a few days later.
- An import runs with the market's `ETL_<CC>_SCHEDULE_ARGS` before the task's
  own flags, so a narrower schedule (`--sources wien`) is kept unless the task
  names its lists.

Pending tasks run under the imports' lock. If another import holds it, the run
changes nothing and the next run tries again. A scheduled import that starts
while a task runs exits as it would next to any other import. A task that fails
is retried by the next run, three failures at most. A task cut short by a
restart of the scheduler (a redeploy) is retried too, and that is no failure:
it is given up only after ten interruptions. To follow the tasks or check on
them:

```sh
apercura-compose logs scheduler | grep -E 'Release task|"job":"release-tasks"'
apercura-compose exec scheduler apercura etl:release-tasks --list
```

`ETL_RELEASE_TASKS=false` turns them off. Then run the commands of the
files in `release-tasks/` yourself, in the order of their names, or run `etl:release-tasks` by hand with
`ETL_RELEASE_TASKS=true`. A task blocked by a circuit breaker beyond its bound
(exit code `2`) waits for you: review the import run named in its `detail`,
then approve it as described in
[data-import.md](./data-import.md#release-tasks).

### Cache warm-up

Pages are cached in the [page cache](#page-cache) on their first visit. A
deploy that replaces the build, or an import that changes pages, leaves them
to be rendered again; so the first visitor is not a crawler waiting on a cold
page, the scheduler also runs `jobs:tick warm` every 5 minutes, two minutes
after `jobs:tick`. Each run requests the next slice of the sitemap URLs from
`INTERNAL_APP_URL` (`http://app:3000`) as `APP_URL`'s host: up to 4 at a time,
5,000 URLs or 4 minutes, whichever comes first, and it stops early when the
app's health check or latency degrades. It continues where the last run
stopped, starts over after a deploy or an import, and stops for good once it
has warmed its budget: what half of the page cache holds (16,384 pages for
the default 1 GB), highest-value pages first (the homes and static pages, the
listings and place hubs, then establishments and practitioners). Warming more
would only evict what it warmed first. Each run logs one line:

```sh
apercura-compose logs scheduler | grep '"job":"warm"'
# {"job":"warm","result":{"generation":"build:…|import:12","warmed":5000,"errors":0,
#  "remaining":181234,"stopped":"count",…}}
apercura-compose exec scheduler apercura jobs:tick warm --restart   # walk again now
```

`WARM_CACHE=false` turns it off; `WARM_CACHE_CONCURRENCY`,
`WARM_CACHE_MAX_URLS`, `WARM_CACHE_MAX_SECONDS`, `WARM_CACHE_MAX_P95_MS` and
`WARM_CACHE_BUDGET_URLS` (`0`: every sitemap URL) tune it
([configuration.md](./configuration.md#cache-warm-up-bun-run-jobstick-warm)).
A larger `CACHE_MAX_MEMORY` raises the budget with it.
On a small server, lower the concurrency to 2 rather than turning it off.

Public pages answer `Cache-Control: public, max-age=0, s-maxage=300,
stale-while-revalidate=3600`: a CDN in front of the app may keep them five
minutes ([public-site.md](./public-site.md#cache-control)).

## First administrator

Administrators review claims and reports. There is no sign-up for them:

1. Create an account at `/pro/inscription`, confirm the email, and set up a
   second factor at `/pro/securite`.
2. Promote it:

   ```sh
   apercura-compose exec postgres psql -U postgres -d apercura \
     -c "UPDATE directory.\"user\" SET is_platform_admin = true WHERE email = 'you@example.org';"
   ```

The admin pages are then under `/pro/admin`.

One of them, "Figures" (`/pro/admin/chiffres`), tells whether the platform is used: what stands now
and what came in each of the last 12 weeks (Monday to Sunday, Paris time), also as a CSV file. It
holds counts only, of the rows that still exist, and the columns of a module only while its
`FEATURE_…` variable is on. A mission or an opening published again counts in the week of its last
publication.

## Reverse proxy

The app only listens on `127.0.0.1:${APP_PORT}`. Put a reverse proxy in front
of it for TLS and set `TRUSTED_PROXY_COUNT` to the number of proxies between
the visitor and the app (1 for a single Caddy or nginx). The app then reads the
client address from the last trusted `X-Forwarded-For` entry for its rate
limits, and the host from `X-Forwarded-Host`. With `0`, forwarded headers are
ignored and every visitor shares one rate-limit bucket; never set it higher
than the real number of proxies, or clients can choose their own address.

Caddy (certificates included):

```caddy
annuaire.example.org {
	reverse_proxy 127.0.0.1:3000
}
```

nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

HSTS (two years, subdomains included) is sent by any production build whose `APP_URL` is
HTTPS. `HSTS_PRELOAD=true` at build time adds `preload`; only set it once the domain and
every subdomain serve HTTPS for good, then submit the domain at <https://hstspreload.org>.
Leaving the list takes months.

In production, any other host name answers a permanent redirect (301 for GET and HEAD, 308
otherwise) to the same page on `APP_URL` (`CANONICAL_HOST_REDIRECT=false` turns it off). A
former domain listed in `LEGACY_HOSTS` has its files redirected too (robots.txt, sitemaps,
images) and its old paths mapped ([public site](./public-site.md#former-urls)). Loopback
hosts and `/api/*` are left alone, so `curl http://127.0.0.1:3000/api/health` keeps working.

## Online booking

Set `FEATURE_BOOKING=true` and recreate the app and the scheduler
(`apercura-compose up -d`). The encryption keys must be set; the app refuses to
start if the booking overlap constraint is missing. Read
[Health data and HDS](#health-data-and-hds) first.

### Reminders by text message

Off by default. Set `FEATURE_SMS=true`, choose who sends the messages (`SMS_PROVIDER`: a gateway of
your own, or an OVHcloud account) and give the variables it needs to the app and the scheduler. Each
practice then turns the reminders on in its agenda settings, and each patient ticks a box to get
one. The provider receives patients' numbers: sign a processing agreement with it first. The setup,
the gateway's format, the narrow rights of OVHcloud's service account and what is kept are in
[sms.md](./sms.md).

### Waiting list

Set `FEATURE_WAITLIST=true` as well, for the app and the scheduler, and each practice gets a switch
"Offer the waiting list" in its agenda settings, off until it is turned on. Patients of that agenda
can then ask, from the booking panel and without an account, to be told when an earlier slot comes
free:

- They give an e-mail address, the latest date that is useful, and the weekdays and halves of the
  day that suit, for the reason they chose. Nothing is active before they enter the code sent to
  the address.
- `jobs:tick waitlist` (every 5 minutes with the rest) reads the slots that can really be booked,
  so it does not matter what freed one: a cancellation, a declined or lapsed request, a removed
  block or wider hours. People are told in the order they confirmed, three at most per freed slot,
  and the next three 30 minutes later if it is still free. The slot is checked again when the
  e-mail leaves.
- Nothing is reserved: the e-mail opens the booking panel on the slot, and the first person who
  books gets it.
- One e-mail every 6 hours per person at most, and 5 in all. An entry ends on its latest date, when
  the person books in that agenda with the same address, after the fifth e-mail, when they leave
  through the link of any of the e-mails, or when the practice turns the switch off or closes. It
  is deleted at that moment; only a count per agenda, month and reason stays. An address never
  confirmed is deleted after 24 hours.
- The practice sees how many people wait for each reason, never who they are.

While an agenda is paused, its list is kept and nobody is told. Turning the feature off hides it at
once and tells nobody any more; the scheduler still deletes each entry on its latest date.

### Messages with patients

`FEATURE_PATIENT_MESSAGES=true` lets a practice and the patient of an appointment write to each
other about it. These messages are health data: switch it on only on hosting certified for it (HDS
in France). Set it for the app and the scheduler, with `FEATURE_NOTIFICATIONS=true`, which e-mails the
practice when a patient writes. Then read [patient-messages.md](./patient-messages.md).

## Notifications

Set `FEATURE_NOTIFICATIONS=true` and recreate the app and the scheduler: the
practitioner space gets its bell and `/pro/notifications`, and the scheduler
sends the emails people asked for there (`jobs:tick notifications`).

For notifications on people's devices, also set `VAPID_PUBLIC_KEY` and
`VAPID_PRIVATE_KEY` (printed, commented out, by `bun run keys:generate` or
`docker run --rm apercura:local keys`) and `VAPID_SUBJECT`, a contact for the
push services (`mailto:` or `https:`). Browsers require HTTPS. The scheduler
then needs outgoing HTTPS to the push services of the browsers in use:
`updates.push.services.mozilla.com` (Firefox), `fcm.googleapis.com` (Chrome and
most others), `*.push.apple.com` (Safari, iPhone, iPad) and
`*.notify.windows.com` (Edge). It calls no other host, unless
`PUSH_EXTRA_HOSTS` adds one. The messages are encrypted for the browser: the
services see that one was sent, to which device and when, not what it says.

Keep the pair: with another one, every device must be turned on again. The four
variables are read when the containers start; add them to
`docker/.env.selfhost` by hand.

## Replacements between practitioners

Set `FEATURE_LOCUM=true` and recreate the app and the scheduler (`apercura-compose up -d`) to let
French doctors, dentists, midwives, nurses and physiotherapists with a verified page offer and take
replacements ([locum.md](./locum.md)). It is off by default and independent of online booking: it
holds no health data, only the practitioners' own. With online booking on as well, a practice can
open its agenda to the locum for the time of the replacement. `LOCUM_RETENTION_MONTHS` (24 by
default) sets how long a replacement is kept after its last day, and a conversation after its last
message. Messages are encrypted with `ENCRYPTION_KEYS`: without it, they cannot be sent. The
scheduler also matches missions with locums every five minutes: without it, "For you" stays empty.
Students can send their replacement licence when the object storage (`S3_*`) and `ENCRYPTION_KEYS`
are set; a platform administrator checks each one under "Student licences".
Alerts need `FEATURE_NOTIFICATIONS` as well. Turning the feature off again hides it at once and
deletes nothing: the scheduler goes on deleting what reaches the end of its retention.

`FEATURE_LOCUM_CONTRACTS=true` adds written contracts and their electronic signature, and a public
generator at `/fr/remplacement/contrat`. The contracts' PDFs go to MinIO, encrypted with
`ENCRYPTION_KEYS`: back up both. The text is a template to check, approved by no council of the Ordre.

`FEATURE_LOCUM_CORRECTIONS=true` lets both sides settle the days worked before a cancellation, and
cancel an issued fee note with a credit note ([locum-corrections.md](./locum-corrections.md)).
Turning it off again deletes nothing: what was agreed and issued stays readable.

## Collaborations, associations and practices to take over

Set `FEATURE_OPENINGS=true` and recreate the app and the scheduler (`apercura-compose up -d`) to let
the same five French professions publish what they look for in the long term and answer each other
([openings.md](./openings.md)). It is off by default and works with or without `FEATURE_LOCUM`. The
answers are encrypted with `ENCRYPTION_KEYS`: without it, they cannot be sent. The reminder a week
before an opening expires needs the scheduler, and `FEATURE_NOTIFICATIONS` to reach the practice.
`OPENINGS_RETENTION_MONTHS` (12 by default) sets how long an opening is kept after its end. Turning
the feature off hides it at once and deletes nothing: the scheduler goes on deleting what reaches the
end of its retention.

## Messages between professionals

Set `FEATURE_MESSAGING=true` and recreate the app and the scheduler (`apercura-compose up -d`) to let
French health professionals with a verified page write to each other ([messaging.md](./messaging.md)).
It is off by default and works with or without `FEATURE_LOCUM`. Messages are encrypted with
`ENCRYPTION_KEYS`: without it, they cannot be sent. `FEATURE_NOTIFICATIONS` tells people about a new
message. `MESSAGING_RETENTION_MONTHS` (24 by default) sets how long a conversation is kept after its
last message. It is not a secure health messaging service, and its pages say so. Turning the feature
off hides it at once and deletes nothing: the scheduler goes on deleting what reaches the end of its
retention.

## Paid services

Off by default, and nothing on a self-hosted instance is paid for without it. Set
`FEATURE_BILLING=true`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `BILLING_PLANS`, then
recreate the app and the scheduler (`apercura-compose up -d`), to let practices in France pay for the
phone assistant and the text messages on Stripe's pages. Stripe must be set up first, and your legal
pages completed: follow [billing.md](./billing.md#setting-it-up-in-stripe). Stripe must reach
`/api/billing/webhook` from the internet. Turning the feature off does not end the subscriptions:
cancel them in Stripe first, and keep the key set.

## Alerts about new patients

Set `FEATURE_NEW_PATIENT_ALERTS=true` and recreate the app and the scheduler (`apercura-compose up -d`)
to let a patient in France ask to be told when a practitioner nearby starts to take new patients
([new-patient-alerts.md](./new-patient-alerts.md)). It is off by default, works without online booking,
and needs `ENCRYPTION_KEYS`, `BLIND_INDEX_KEY`, `ALTCHA_HMAC_KEY` and a mail server. Turning it off
stops the messages at once, and the scheduler goes on erasing the addresses in time.

## Announcements

Set `FEATURE_ANNOUNCEMENTS=true` and recreate the app (`apercura-compose up -d`) to let the owners
of claimed pages in France post short practical notices on their page and practice site
([public-site.md](./public-site.md#announcements)). It is off by default and needs nothing else.
Turning it off hides them at once and closes the editor; the rows stay, and the scheduler goes on
deleting them 90 days after their last day. They never reach search results, the widget or the MCP
server.

## Territory pages

Set `FEATURE_TERRITORIES=true` and recreate the app to give a department, an intercommunal body or a
CPTS the page of its area ([territories.md](./territories.md)). It is off by default. A platform
administrator creates the page at `/pro/admin/territoires`, chooses its places, links the accounts
that write it and approves each text before it is public. Logos need the object storage (`S3_*`). The
page shows openings and replacements only while `FEATURE_OPENINGS` and `FEATURE_LOCUM` are on. Turning
the feature off hides every page at once and deletes nothing.

## Open data files

Set `FEATURE_OPEN_DATA=true` and recreate the app and the scheduler to publish France's
establishments as open data files, a new edition every month ([open-data.md](./open-data.md)). They
go to the object storage, under `open-data/`, and are downloaded through the app. The first edition
is written by the next run of the scheduler after an import of France. Turning the feature off hides
the page and the files at once; those already written stay in the storage.

## Phone assistant

Set `FEATURE_VOICE_ASSISTANT=true` with online booking on, and recreate the app and the scheduler
(`apercura-compose up -d`): practices in France get the settings of an automated phone assistant and
a trial in writing ([voice-assistant.md](./voice-assistant.md)). It is off by default and needs a
language model: `VOICE_AI_API_KEY` for Anthropic's, or `VOICE_AI_PROVIDER=openai-compatible` with
`VOICE_AI_BASE_URL` and `VOICE_AI_MODEL` for one on your own machines. Messages and transcripts are
encrypted with `ENCRYPTION_KEYS`. Apercura contains no telephony: real calls need a separate worker,
which signs with `VOICE_WORKER_SECRET`. Leave that secret unset until the conditions listed there
are met. Turning the feature off hides it at once; the scheduler goes on deleting what reaches the
end of its retention.

## Pages managed by their structure

Set `FEATURE_STRUCTURES=true` and recreate the app: the person in charge of a French health centre
or maison de santé can claim its establishment page with a document, then its team edits it at
`/pro/structures` ([what it is](./public-site.md#pages-managed-by-their-structure)). An
administrator decides each claim in the usual queue, after calling the number of the register.
Documents need the same encryption keys and bucket as practitioners' claims
(`FEATURE_CLAIM_DOCUMENTS`). Turning the feature off again hides what the structures stated and
deletes nothing. Public pages already in the [page cache](#page-cache) keep their former content
until they are rendered again: `apercura-compose restart valkey` empties it, so that they follow at
once.

## The API for professionals' software

Two variables, off by default, then recreate the app ([pro-api.md](./pro-api.md)):

- `FEATURE_PRO_API_PAGE=true` publishes France's page `/fr/api`, its request form, and the form to object
  to commercial contact, `/fr/opposition-demarchage`. Requests are encrypted with `ENCRYPTION_KEYS`;
  objections are hashed with `BLIND_INDEX_KEY`: without them, the forms cannot be sent.
- `FEATURE_PRO_API=true` opens `/api/v1` to the keys an administrator creates at
  `/pro/admin/demandes-api`. An answer is never kept by a shared cache; do not add one in front.

Before selling anything with it, read [what each licence allows](./pro-api.md#licences) and what the list
leaves out. Turning either off deletes nothing: keys, objections and requests stay, and the scheduler goes
on deleting requests after 12 months.

## Claims by post

Set `FEATURE_CLAIM_BY_POST=true` and recreate the app and the scheduler: a page of France can then be
claimed with a code posted to the address the register holds
([what it is](./claim-by-post.md)). It needs the encryption keys, and someone who prints the letters
at `/pro/admin/courriers` and posts them, about once a week: nothing is sent by itself. Give
`LEGAL_PUBLISHER_ADDRESS`, which the letters print as the sender's. Letters under way when the
feature is turned off again can no longer be used.

With `FEATURE_BOOKING` on as well, a structure can run the agenda of a practitioner who works there,
once both agree ([structures](./structures.md)). There is no other variable. It needs
`ENCRYPTION_KEYS`, as every agenda, and the scheduler: `jobs:tick` refreshes the next free time shown
on the structure's page and deletes the agreements that are over. Turning either feature off stops
online booking in those agendas and cancels nothing: the appointments come back with the feature.

## Practice sites

Set `FEATURE_PRACTICE_SITES=true` and recreate the app: the owner of a claimed
and published page can make a small web site of it at `/pro/site`, served at
`/site/{address}` ([what it is](./public-site.md#practice-sites)). Their legal
notice names the host of your `LEGAL_HOST_*` variables. Nothing else is needed.

Optionally, give every site a host of its own, which search engines may index:

1. Choose a domain used for nothing else, e.g. `sites.example.org`, never the
   host of `APP_URL` nor a parent of it. Under a domain of its own rather than
   the directory's, a site can never be taken for a page of the directory.
2. Point every name under it to the server with one wildcard DNS record:
   `*.sites.example.org. A 203.0.113.10` (and `AAAA` for IPv6).
3. Get a wildcard certificate for `*.sites.example.org`. Certificate
   authorities deliver one only through a DNS challenge (ACME `DNS-01`): the
   ACME client needs an API token of your DNS provider, best limited to that
   zone. Plain HTTP is not enough: the app asks browsers for HTTPS on every
   host it answers (HSTS).
4. Send that host to the app like the main one, the `Host` header unchanged.
   With Caddy, built with the module of your DNS provider:

   ```caddy
   *.sites.example.org {
   	tls {
   		dns <provider> {env.DNS_API_TOKEN}
   	}
   	reverse_proxy 127.0.0.1:3000
   }
   ```

   With nginx, a second `server` block with `server_name *.sites.example.org;`,
   the wildcard certificate and the same `location` as above.
5. Set `PRACTICE_SITE_DOMAIN=sites.example.org` and recreate the app.

On these hosts the app answers with the site and nothing else: no directory
page, no API, no sign-in. The addresses under `/site/` keep working, unindexed.
Both variables are read when the container starts; add them to
`docker/.env.selfhost` by hand. A practitioner who wants a domain name of their
own downloads the site and hosts the files elsewhere: the app serves none.

## The practitioner's own calendar

Set `FEATURE_CALENDAR_SYNC=true` and recreate the app and the scheduler (`apercura-compose up -d`)
to let practitioners link, for each place of their agenda, the calendar they already use: a private
iCalendar address (Google Calendar, Outlook, any `.ics` link) or a CalDAV account (iCloud,
Nextcloud, Fastmail…) with an app password. It needs the encryption keys. To let them connect a
Google or a Microsoft account instead, register this server with each provider:
[calendar-accounts.md](./calendar-accounts.md).

- **Read**, every 15 minutes: the start and end of busy times, over the booking period. Nothing else
  of an event is stored: not even an identifier, or a hashed one, encrypted, for a Google or
  Microsoft account. Patients can no longer book those times; an
  appointment already taken stays, and the agenda says that both overlap.
- **Written**, only to a CalDAV calendar the practitioner chooses, or to the separate calendar made in
  their Google or Microsoft account: each confirmed appointment as
  "Appointment", with its type if they ask for it, never the patient's name.
- **Failures**: after 24 hours without an answer the practitioner is notified once
  (`FEATURE_NOTIFICATIONS`), and the settings show why. The last busy times known still block.

The app and the scheduler need outgoing HTTPS to the calendars' servers, whatever they are. They
only call public addresses, with a valid certificate. For a Nextcloud on your own network, set
`CALENDAR_SYNC_ALLOW_PRIVATE_HOSTS=true` and give it a certificate the containers trust
(`NODE_EXTRA_CA_CERTS` for a private authority): every practitioner of the instance may then point
the server at that network, so keep it off on an instance open to people you do not know. Turning the
feature off again stops the readings and the blocking at once; the links stay until they are removed.

## Rounds of home visits

Set `FEATURE_HOME_ROUNDS=true` and recreate the app and the scheduler for practices that visit
patients at home: travel counted from the distance between communes, the round of a day, and a shorter
order to confirm. Nothing else is needed. For travel times by road, run an OSRM server of your own and
set `ROUTING_URL`: [home-rounds.md](./home-rounds.md#a-routing-server-optional).

## Consultations by video

`FEATURE_TELECONSULTATION=true` lets a practice hold appointment types by video, on a LiveKit server
you run with `docker/compose.livekit.yml`. Leave it off until the app and that server are with a
certified host of health data. Setup, ports and what is kept: [teleconsultation.md](./teleconsultation.md).

## Backups and restore

Three things to back up, together:

1. **The database**, with `pg_dump` (custom format, compressed):

   ```sh
   apercura-compose exec -T postgres pg_dump -U postgres -Fc apercura > "apercura-$(date +%F).dump"
   ```

2. **The files** in MinIO (photos, claim documents), e.g. a copy of the
   `minio-data` volume while MinIO is stopped, or `mc mirror` to another S3.
3. **`docker/.env.selfhost`**, kept apart from the dumps. Patient data and
   claim documents are encrypted with `ENCRYPTION_KEYS` and `BLIND_INDEX_KEY`:
   a dump without them cannot be read, by you either.

Run the dump daily from the host's cron, keep several days, copy them off the
machine, and test a restore regularly. To restore into a fresh stack:

```sh
apercura-compose down                      # keep the volumes of the old stack apart first
docker volume rm apercura-selfhost_postgres-data
apercura-compose up -d postgres            # recreates the roles from docker/.env.selfhost
apercura-compose exec -T postgres pg_restore -U postgres -d apercura --clean --if-exists < apercura-2026-11-22.dump
apercura-compose up -d                     # migrations, app, scheduler
```

The roles are not part of a `pg_dump`: the init script recreates them on an
empty volume with the passwords of the environment file, before the restore (and the last
`up -d` sets them again through `migrate`).

### Verify a backup

A backup is only known to work once it has been restored. `scripts/verify-backup.sh`
restores a dump into a throwaway PostGIS container (no published port, no network, removed
on exit) and checks the result:

```sh
scripts/verify-backup.sh apercura-2026-11-22.dump
```

It creates the four roles without login (they are not in the dump, and the grants need
them), restores with `pg_restore --exit-on-error`, then checks the extensions, the schemas,
the number of applied migrations (the migrations of the checkout; override with
`VERIFY_EXPECTED_MIGRATIONS` for a dump of another version), the overlap constraints of booking
and of replacements, the grants of `apercura_app`, `apercura_etl`, `apercura_readonly` and `apercura_jobs`, and that the directory
holds at least `VERIFY_MIN_PRACTITIONERS` practitioners (default 1), then prints row counts
and the date of the last successful import. It exits 1 if anything fails. Patient fields stay
encrypted: the keys are never needed.

Run it after every change to the backup job and at least monthly, on a machine with Docker
and enough disk for one restore, never on the production host.

## Upgrades

```sh
git pull
apercura-compose up -d --build
```

The image is rebuilt, `migrate` applies the new migrations, then the app and
the scheduler restart on the new version. Within 15 minutes the scheduler runs
the release's one-off data operations, if it has any
([release tasks](#release-tasks)). Read the release notes first and take
a backup: migrations only go forward, a rollback is a restore. Pages cached by
the previous version are never served again (the page cache's keys carry the
build id; Valkey evicts the old ones) and are regenerated on their first
request or by the warm-up; the `next-cache` volume can be deleted at any time.

To move to a new PostgreSQL major version, dump, change the image in
`docker/compose.selfhost.yml`, restore into a new volume.

## Key rotation

| Secret                                  | How                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ENCRYPTION_KEYS`                       | Add a new version (`1:old,2:new`), set `ENCRYPTION_ACTIVE_KEY=2`, `apercura-compose up -d`. New data uses version 2. Then run `apercura-compose run --rm scheduler jobs:tick rotate-keys`: it re-wraps the practices' data keys and re-encrypts the other encrypted texts and claim documents with version 2. Once a second run reports `"rewrapped": 0, "remaining": 0, "texts": 0, "documents": 0`, remove version 1. |
| `BLIND_INDEX_KEY`                       | Do not rotate it: existing indexes (search of encrypted emails and phones) would stop matching, and so would the codes of the letters on their way.                                                                                                                                                                                                                                                                     |
| `BETTER_AUTH_SECRET`                    | Replace it: every session ends, users sign in again (without `RATE_LIMIT_KEY`, the sign-in rate-limit counters reset too).                                                                                                                                                                                                                                                                                              |
| `RATE_LIMIT_KEY`, `ALTCHA_HMAC_KEY`     | Replace at any time: rate-limit counters reset, pending booking challenges fail once.                                                                                                                                                                                                                                                                                                                                   |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Only if the private key leaked: replace both. The push services refuse messages to the devices registered with the old pair until their owners turn notifications on again.                                                                                                                                                                                                                                             |
| `REVALIDATE_SECRET`, `JOBS_SECRET`      | Replace at any time; the app, the scheduler and the import read the same file.                                                                                                                                                                                                                                                                                                                                          |
| Database passwords                      | Change `APERCURA_APP_DB_PASSWORD` (or `_ETL_`, `_READONLY_`, `_JOBS_`) in the file and `apercura-compose up -d`: `migrate` sets the new password, then the services using it restart with it. `POSTGRES_PASSWORD` is only read on first start: `ALTER ROLE postgres WITH PASSWORD '…';` in `psql`, then the file and `up -d`.                                                                                           |
| `S3_SECRET_ACCESS_KEY`                  | Update the file and rerun `apercura-compose up -d`: `minio-init` sets the new secret (with `MINIO_ROOT_PASSWORD`; otherwise rotate it at the S3 provider first).                                                                                                                                                                                                                                                        |

`apercura-compose up -d` recreates every container whose environment changed.

## External database and S3

`docker/compose.app.yml` is the application stack alone: no `postgres`, no
`minio`, and no dependency on them, so restarting or redeploying it never
touches the data. Point it at a PostgreSQL 17 with PostGIS (the
`postgis/postgis:17-3.7` image, or a managed database offering PostGIS,
`pg_trgm`, `unaccent` and `btree_gist`) and at any S3-compatible storage:

```sh
docker compose -f docker/compose.app.yml --env-file docker/.env.selfhost up -d --build
```

with, in the same environment file, in addition to the variables of [Start](#start):

| Variable                                                   | Value                                                                                                                                                                                         |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APERCURA_DB_HOST`, `APERCURA_DB_PORT`, `APERCURA_DB_NAME` | Where the database is (default `postgres`, `5432`, `apercura`). The app, the import and the scheduler connect there with their roles.                                                         |
| `DATABASE_URL_MIGRATE`                                     | A superuser URL for `migrate` (extensions, roles), e.g. `postgres://postgres:…@db.internal:5432/apercura`. Without it, `migrate` builds one from `POSTGRES_PASSWORD` for the user `postgres`. |
| `S3_ENDPOINT`                                              | The S3 API, path-style (default `http://minio:9000`).                                                                                                                                         |
| `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`                   | A MinIO administrator: `minio-init` then creates the bucket and the app's key limited to it. Empty: `minio-init` does nothing; create the bucket and a key limited to it at the provider.     |

The containers must reach the database and the storage by these names: put them
on a shared Docker network, or use addresses reachable from the containers. On
a **new, empty database** there is nothing to prepare beyond the database itself:
the migrations create the four roles without login when they are missing
(migrations 0004 and 0016) and `migrate` gives each role whose
`APERCURA_*_DB_PASSWORD` is set its login and password. With a migration user
that is not a superuser, create the roles beforehand (see
[data-import.md](./data-import.md)); `migrate` then warns and leaves their
passwords to you. Coolify's version of this layout is in
[deploy-vps.md](./deploy-vps.md#under-coolify).

## Page cache

Pages are rendered on their first visit and cached in the `valkey` service:
the HTML, the RSC payload and the segments of each page, compressed (about
25 KB a page), and the results of the cached queries. The app's handlers
(`apps/web/cache-handler`, [configuration.md](./configuration.md#page-cache-appswebcache-handler))
use it when `CACHE_REDIS_URL` is set, which `docker/compose.app.yml` does
(`redis://valkey:6379`). Its size is fixed:

- `CACHE_MAX_MEMORY` (default `1gb`, about 32,000 pages with their queries) is
  Valkey's `maxmemory`; past it, the least recently used entries are evicted
  (`allkeys-lru`). `CACHE_MEM_LIMIT` (default `1280m`) is the container's
  memory limit: keep it about a quarter above `CACHE_MAX_MEMORY`. Raise both
  together where RAM allows, e.g. `2gb` and `2560m`.
- Nothing is persisted (no RDB, no AOF, no volume): a restart of `valkey`
  starts empty, pages are rendered again on demand and by the warm-up.
- Keys carry the build id: a new image never serves the previous build's pages
  (whose scripts are gone); the old keys are evicted as the new ones come in.
- It is never a dependency: Valkey down, slow or full makes a page a cache
  miss (rendered, as on its first visit), never an error, and `/api/health`
  does not look at it. `/api/revalidate` answers 503 while it is unreachable,
  so the import sends its cache tags again later.
- Not published, no port on the host. Under Coolify's predefined network, where
  another stack may have a `valkey` service too, set `CACHE_REDIS_PASSWORD`
  (letters and digits): the server then requires it, and the app sends it.

```sh
apercura-compose exec valkey valkey-cli info memory | grep used_memory_human
apercura-compose exec valkey valkey-cli dbsize
```

Without `CACHE_REDIS_URL` (another deployment, `next start` by hand), the app
keeps Next.js's own caches: pages on its disk (`.next/server`, uncompressed,
about 225 KB a page) and a 50 MB memory cache. Disk writes then stop while the
disk has less than `CACHE_DISK_MIN_FREE_MB` (1024) free, and a full or
read-only disk never makes a page fail.

Run **one replica** of the app: the scheduler and the import send their cache
tags to `app`, one instance. A single instance with 2 to 4 GB of RAM, plus the
page cache's, serves the whole of France.

## Directory-only mode

With `FEATURE_BOOKING=false` (the default) Apercura is a public directory with
practitioner accounts and no health data. It can then run on any Node.js host,
Vercel included, for a demo or a fork:

- a PostgreSQL 17+ with PostGIS, `pg_trgm`, `unaccent` and `btree_gist`
  (applied by the migrations);
- the web app built from `apps/web` (`bun install`, then `bun run build`), with
  `APP_URL`, `DATABASE_URL`, `BETTER_AUTH_SECRET`, `RATE_LIMIT_KEY`,
  `REVALIDATE_SECRET` and SMTP;
- the migrations and the import run from any machine that reaches the database
  (`bun run db:migrate`, `bun run etl:fr`), weekly;
- `FEATURE_CLAIM_DOCUMENTS=false` if you do not want to store claim documents
  (then no S3 storage and no encryption keys are needed: practitioners claim
  with Pro Santé Connect or the registry email).

`jobs:tick` still refreshes the next free slots and purges claim documents;
without booking, replacements and claim documents it has nothing to do.

## Smoke test

`docker/smoke-test.sh` builds the image, starts the stack under its own project
name on port 3090 with throwaway secrets, imports the **synthetic** fixtures,
checks the home page, a practitioner page, `/api/health`, `jobs:tick`, the
release tasks' table and switch (the stack runs with `ETL_RELEASE_TASKS=false`)
and the import role's grants, then removes everything. It runs twice: `selfhost`, the
whole of `docker/compose.selfhost.yml`, and `external`, `docker/compose.app.yml`
alone against a PostGIS and a MinIO started apart, fresh and without the init
script (`migrate` starts while PostGIS is still initialising and waits for it),
where it also checks that the migrations created the roles and that each logs in with its password, that the
app's S3 key cannot create buckets, and that removing the application's
containers leaves the data alone. CI runs both on every pull request
(`docker/smoke-test.sh selfhost`, `docker/smoke-test.sh external`).
