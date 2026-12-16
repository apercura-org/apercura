#!/bin/sh
# Entry point of the Apercura image: one image, one command per role.
set -eu

usage() {
	cat <<'EOF'
Usage: apercura <command> [arguments]

  serve                  Start the web app (default; listens on $PORT, 3000)
  migrate                Wait for the database, apply pending migrations and the roles'
                         passwords (DATABASE_URL_MIGRATE, or built from POSTGRES_PASSWORD)
  jobs:tick [job]        Run the scheduled jobs once (expire, reminders, outbox,
                         notifications, absences, new-patients, next-free, purge,
                         claim-documents), rotate-keys after a key rotation, or
                         warm [--restart] for the next slice of the cache warm-up
  etl:fr [flags]         Import the French open data (e.g. --department 75, --dry-run)
  etl:at [flags]         Import the Austrian open data (Vienna, Styria, Salzburg lists)
  etl:gb [flags]         Import the UK's NHS and care regulators' open data (practices, opticians, care services)
  etl:cz [flags]         Import the Czech register of healthcare providers (NRPZS)
  etl:es [flags]         Import the Spanish register of health centres (REGCESS)
  etl:it [flags]         Import the Italian Ministry of Health's pharmacies and hospitals
  etl:de [flags]         Import the German directory of hospitals and clinics (Destatis)
                         and the Thuringian and Brandenburg pharmacy lists
  etl:ch [flags]         Import the Swiss hospitals (FOPH) and the cantons' open lists
  etl:ee [flags]         Import the Estonian Health Board's providers and the State Agency of
                         Medicines' pharmacies (non-commercial use only: CC BY-NC-SA 3.0)
  etl:pl [flags]         Import the Polish register of healthcare entities (RPWDL)
  etl:no [flags]         Import the Norwegian establishments of care (Brønnøysundregistrene's
                         Enhetsregisteret, NLOD 2.0) located with Kartverket's addresses
  etl:ie [flags]         Import the Irish pharmacies (PSI), nursing homes (HIQA), and the HSE's
                         hospitals and health centres
  etl:fi [flags]         Import the Finnish public health service locations (the Finnish
                         Service Catalogue, PTV, CC0 1.0)
  etl:lt [flags]         Import the Lithuanian licence register of health-care institutions
                         (VASPVT)
  etl:si [flags]         Import the Slovenian personal doctors (ZZZS), with whether each
                         takes new patients
  etl:cy [flags]         Import the Cypriot pharmacies, state hospitals and health centres
                         (the Ministry of Health's lists on data.gov.cy, CC BY 4.0)
  etl:lv [flags]         Import the Latvian GP practices (NVD), hospitals and pharmacies (ZVA)
  etl:se [flags]         Import the Swedish licensed pharmacies (Läkemedelsverket) and
                         Västra Götaland's health centres
  etl:mt [flags]         Import the Maltese community pharmacies (the Medicines Authority's
                         register of licensed pharmacies, CC BY 4.0)
  etl:hr [flags]         Import the Croatian contracted doctors (HZZO's lists of family
                         doctors, paediatricians, gynaecologists and dentists, Otvorena dozvola)
  etl:nl [flags]         Import the Dutch pharmacies (IGJ's register of established
                         pharmacists, CC0 1.0) and hospital locations (RIVM, VZinfo.nl)
  etl:be [flags]         Import the Belgian places of care (Flanders' care facilities,
                         Modellicentie voor gratis hergebruik; Wallonia's care homes, CC BY 4.0;
                         INAMI's maisons médicales, free re-use with the source named)
  etl:dk [flags]         Import the Danish pharmacies and their branches (the Medicines
                         Agency's list, "Kilde: Lægemiddelstyrelsen")
  etl:sk [flags]         Import the Slovak health facilities and pharmacies (the Banská
                         Bystrica and Trnava regions' eVÚC registers, CC BY)
  etl:is [flags]         Import the Icelandic pharmacies, their branches and medical centres
                         (the Medicines Agency's lists, "Heimild: Lyfjastofnun")
  etl:places [flags]     Import the communes, departments and regions (--country at: the
                         Austrian Bundesländer and Gemeinden; --country gb: the UK regions,
                         local authorities and towns; --country cz: the Czech regions,
                         districts and municipalities; --country es: the Spanish
                         communities, provinces and municipalities; --country it: the
                         Italian regions, provinces and municipalities; --country de: the
                         German Länder, Kreise and Gemeinden; --country ch: the Swiss
                         cantons, districts and communes; --country ee: the Estonian
                         counties, municipalities and settlements; --country pl: the Polish
                         voivodeships, powiats and gminas; --country no: the
                         Norwegian counties and municipalities; --country ie: the Irish provinces,
                         counties and census towns; --country fi: the Finnish
                         regions, wellbeing services counties and municipalities; --country lt:
                         the Lithuanian counties, municipalities and settlements; --country si: the
                         Slovenian statistical regions and municipalities, with the
                         settlements, postal areas and streets that locate the practices; --country cy: the Cypriot
                         districts, municipalities and communities; --country lv: the Latvian
                         regions, municipalities, towns and parishes; --country se: the Swedish
                         counties and municipalities; --country mt: the Maltese regions,
                         districts and localities; --country hr: the Croatian counties, towns,
                         municipalities and Zagreb's city districts, with the settlements and
                         postcodes that locate the practices, from GeoNames; --country nl: the
                         Dutch provinces and municipalities; --country be: the Belgian
                         provinces, municipalities, localities and postcodes, from GeoNames)
  etl:place-names [flags]
                         Import the other names of a market's places from GeoNames (CC BY
                         4.0), which the search finds them by: --country se, fi, ee, lv, lt,
                         cy, nl, be or no (several, comma separated), after the market's places
  etl:postcodes [flags]  Import the point of every postcode (GeoNames, CC BY 4.0; Code-Point
                         Open, OGL, for Great Britain), which the search lists the nearest
                         places of care from: --country (several, comma separated; every
                         market by default), after the markets' places; --dry-run
  etl:duty [flags]       Refresh the pharmacies on duty from each rota (Cyprus: the
                         Pharmaceutical Services' rota on data.gov.cy, CC BY 4.0), the next two
                         weeks; the scheduler runs it every hour (--source, --dry-run)
  etl:outbox             Send the pending cache tags to the app
  etl:source-preflight --source refdata|refdata-archive|stockholm
                         Check an authorized source archive without importing it
  etl:release-tasks [--list]
                         Run the release tasks still pending: the one-off data operations a
                         deploy needs (packages/etl/src/release-tasks/), once, in order;
                         --list prints their state (the scheduler runs it every 15 minutes)
  scheduler              Run jobs:tick and the cache warm-up every 5 minutes and the open data
                         imports (supercronic)
  keys                   Print fresh random secrets for the environment file
  help                   Show this help

Any other command runs as is (for example `sh`).
EOF
}

# host:port/database of the URLs built below (docker/compose.app.yml passes the three).
database_address() {
	printf '%s:%s/%s' "${APERCURA_DB_HOST:-postgres}" "${APERCURA_DB_PORT:-5432}" "${APERCURA_DB_NAME:-apercura}"
}

# The audit log retention's own role: build its URL from APERCURA_JOBS_DB_PASSWORD (set by
# docker/compose.app.yml) unless DATABASE_URL_JOBS is given. Both empty: left unset, and
# the jobs skip that purge with a warning. Never printed.
jobs_database_url() {
	if [ -z "${DATABASE_URL_JOBS:-}" ]; then
		if [ -n "${APERCURA_JOBS_DB_PASSWORD:-}" ]; then
			DATABASE_URL_JOBS="postgres://apercura_jobs:${APERCURA_JOBS_DB_PASSWORD}@$(database_address)"
			export DATABASE_URL_JOBS
		else
			unset DATABASE_URL_JOBS
		fi
	fi
}

# The migrations' superuser: DATABASE_URL_MIGRATE when given (an external database), otherwise
# built from POSTGRES_PASSWORD for the `postgres` user (docker/compose.selfhost.yml). Both
# empty: left unset, and the migration falls back to DATABASE_URL or stops. Never printed.
migrate_database_url() {
	if [ -z "${DATABASE_URL_MIGRATE:-}" ]; then
		if [ -n "${POSTGRES_PASSWORD:-}" ]; then
			DATABASE_URL_MIGRATE="postgres://postgres:${POSTGRES_PASSWORD}@$(database_address)"
			export DATABASE_URL_MIGRATE
		else
			unset DATABASE_URL_MIGRATE
		fi
	fi
}

command="${1:-serve}"
[ "$#" -gt 0 ] && shift

case "$command" in
serve)
	exec node /app/apps/web/server.js "$@"
	;;
migrate | db:migrate)
	migrate_database_url
	exec bun /app/cli/migrate.js "$@"
	;;
jobs | jobs:tick)
	jobs_database_url
	exec bun /app/cli/jobs.js "$@"
	;;
etl:fr | etl:at | etl:gb | etl:cz | etl:es | etl:it | etl:de | etl:ch | etl:ee | etl:lt | etl:lv | etl:no | etl:cy | etl:pl | etl:ie | etl:fi | etl:si | etl:se | etl:mt | etl:hr | etl:nl | etl:be | etl:sk | etl:dk | etl:is | etl:places | etl:place-names | etl:postcodes | etl:duty | etl:outbox | etl:release-tasks | etl:source-preflight)
	# The import only uses APP_URL to send cache tags to the app: inside a private network it
	# can reach it directly (INTERNAL_APP_URL, e.g. http://app:3000) instead of the public URL.
	if [ -n "${INTERNAL_APP_URL:-}" ]; then
		export APP_URL="$INTERNAL_APP_URL"
	fi
	exec bun /app/cli/etl.js "$command" "$@"
	;;
scheduler)
	# Exported before exec: supercronic and its jobs inherit it.
	jobs_database_url
	exec supercronic -passthrough-logs /app/crontab
	;;
keys)
	exec node -e '
const { generateKeyPairSync, randomBytes } = require("node:crypto");
const key = () => randomBytes(32).toString("base64");
console.log(`ENCRYPTION_KEYS=1:${key()}`);
console.log("ENCRYPTION_ACTIVE_KEY=1");
console.log(`BLIND_INDEX_KEY=${key()}`);
console.log(`BETTER_AUTH_SECRET=${key()}`);
console.log(`RATE_LIMIT_KEY=${key()}`);
console.log(`ALTCHA_HMAC_KEY=${key()}`);
console.log(`REVALIDATE_SECRET=${key()}`);
console.log(`JOBS_SECRET=${key()}`);
const { x, y, d } = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" });
const point = Buffer.concat([Buffer.of(4), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]);
console.log("# Web Push, optional: uncomment the three, with your own contact as the subject.");
console.log(`# VAPID_PUBLIC_KEY=${point.toString("base64url")}`);
console.log(`# VAPID_PRIVATE_KEY=${d}`);
console.log("# VAPID_SUBJECT=mailto:contact@example.org");
'
	;;
help | --help | -h)
	usage
	;;
*)
	exec "$command" "$@"
	;;
esac
