/**
 * Schema `directory`: open data (places, practitioners, sites, activities),
 * practitioner-owned data and the read models built from them.
 *
 * Ownership (see docs/data-import.md):
 * - Import-owned tables and columns are rewritten by `etl:fr` on every run.
 * - Practitioner/app-owned tables and columns are never written by the import;
 *   the `apercura_etl` database role cannot even update them.
 *
 * Codes (INSEE, department, FINESS, postcodes, RPPS) are always text.
 */
import { sql } from "drizzle-orm";
import {
	type AnyPgColumn,
	bigint,
	boolean,
	check,
	doublePrecision,
	index,
	integer,
	jsonb,
	primaryKey,
	real,
	smallint,
	text,
	timestamp,
	unique,
	uniqueIndex,
} from "drizzle-orm/pg-core";
import { directory } from "./schemas";
import { geographyPoint, geometryMultiPolygon } from "./types";

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

/** Small key/value table for directory-wide metadata (e.g. last import run). */
export const meta = directory.table("meta", {
	key: text().primaryKey(),
	value: text().notNull(),
	updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------
// Places (import-owned)
// ---------------------------------------------------------------------------

/**
 * Places of every market, each in the four kinds the listings use. France:
 * regions, departments, communes and the municipal arrondissements of Paris,
 * Lyon and Marseille (INSEE codes). Austria: Bundesländer as departments,
 * Gemeinden as communes and the 23 districts of Vienna as arrondissements of
 * the Gemeinde Wien (Statistik Austria codes); no regions.
 */
export const places = directory.table(
	"places",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		/** ISO 3166-1 alpha-2 code of the market. Codes and slugs are unique within it. */
		country: text().notNull().default("FR"),
		kind: text().notNull(),
		/** Official code within the country: INSEE (France), Statistik Austria (Austria). */
		code: text().notNull(),
		name: text().notNull(),
		/** Stored once, never recomputed (a rename keeps the old slug as an alias). */
		slug: text().notNull(),
		/** Department of the place, read from the source, never cut from a code. */
		departmentCode: text(),
		regionCode: text(),
		parentId: integer().references((): AnyPgColumn => places.id),
		centroid: geographyPoint(),
		population: integer(),
		postcodes: text().array().notNull().default(sql`'{}'::text[]`),
		/** Set when a commune merged into another one (pages redirect with a 308). */
		successorId: integer().references((): AnyPgColumn => places.id),
		sourceHash: text(),
		removedAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("places_kind_code_uq").on(table.country, table.kind, table.code),
		uniqueIndex("places_top_slug_uq")
			.on(table.country, table.slug)
			.where(sql`${table.kind} in ('region', 'department')`),
		uniqueIndex("places_local_slug_uq")
			.on(table.country, table.departmentCode, table.slug)
			.where(sql`${table.kind} in ('commune', 'arrondissement')`),
		index("places_parent_idx").on(table.parentId),
		index("places_postcodes_idx").using("gin", table.postcodes),
		index("places_centroid_idx").using("gist", table.centroid),
		check(
			"places_kind_check",
			sql`${table.kind} in ('region', 'department', 'commune', 'arrondissement')`,
		),
	],
);

/** Former slugs of a place (rename): they redirect to the current slug. */
export const placeSlugAliases = directory.table(
	"place_slug_aliases",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		placeId: integer()
			.notNull()
			.references(() => places.id, { onDelete: "cascade" }),
		/** Market of the place. */
		country: text().notNull().default("FR"),
		/** Department scope of the slug; null for regions and departments. */
		departmentCode: text(),
		slug: text().notNull(),
		createdAt: createdAt(),
	},
	(table) => [
		unique("place_slug_aliases_uq")
			.on(table.country, table.departmentCode, table.slug)
			.nullsNotDistinct(),
	],
);

/**
 * What an import matches facilities to places with when its lists name towns rather than codes
 * (Ireland): the place's boundary (a county's, a census town's), for the facilities a list
 * locates by a point, and the other names a place goes by (the gazetteer's localities inside a
 * town, their Irish names, a few documented by hand), for those a list names by town. Written
 * by `etl:places`, read by the market's import, never shown on a page.
 */
export const placeLookup = directory.table(
	"place_lookup",
	{
		placeId: integer()
			.primaryKey()
			.references(() => places.id, { onDelete: "cascade" }),
		/** Market of the place. */
		country: text().notNull(),
		/** The place's boundary, WGS 84, or null when its source gives none. */
		area: geometryMultiPolygon(),
		/** Other names of the place, as their source writes them (`Tallaght`, `An Spidéal`). */
		aliases: text().array().notNull().default(sql`'{}'::text[]`),
		sourceHash: text(),
		updatedAt: updatedAt(),
	},
	(table) => [
		index("place_lookup_country_idx").on(table.country),
		index("place_lookup_area_idx").using("gist", table.area),
	],
);

/**
 * The other names a place goes by, which "Où ?" finds it by when no place of its market bears
 * the name: the other official language's name of a municipality (Statistics Finland's Swedish
 * names: `Vasa`, `Helsingfors`), the localities inside a town (Ireland's gazetteer: `Tallaght`
 * in Dublin) or a municipality (GeoNames: `Visby` in Gotland, `Ivalo` in Inari), exonyms
 * (`Famagusta`) and names in other scripts (`Нарва`, `Рига`). Each source writes its own rows
 * only (`source`), so a places import never removes another source's names; a removed place
 * keeps its rows and is not found. Matched by `name_key` (`directory.place_name_key`, 0040).
 */
export const placeNames = directory.table(
	"place_names",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		placeId: integer()
			.notNull()
			.references(() => places.id, { onDelete: "cascade" }),
		/** Market of the place. */
		country: text().notNull(),
		/** The name as its source writes it (`Mölnlycke`, `Нарва`). */
		name: text().notNull(),
		/** The name as it is matched: `directory.place_name_key(name)`. */
		nameKey: text().notNull().generatedAlwaysAs(sql`directory.place_name_key(name)`),
		/** Who gave the name: `ie-gazetteer`, `fi-tilastokeskus`, `geonames`. */
		source: text().notNull(),
		/** ISO 639 language of the name, when its source gives one. */
		lang: text(),
		createdAt: createdAt(),
	},
	(table) => [
		uniqueIndex("place_names_uq").on(table.placeId, table.source, table.name),
		index("place_names_key_idx").on(table.country, table.nameKey),
		index("place_names_source_idx").on(table.country, table.source),
	],
);

/**
 * The point of each postcode of a market (#366), which a postcode typed in "Où ?" is searched
 * around, nearest first: GeoNames' postal codes (CC BY 4.0) for every market, and the UK's
 * postcode sectors and outward codes from Code-Point Open (OGL), Northern Ireland's outward codes
 * from GeoNames. Codes in the market's written form (`20144`, `00-950`, `LV-1050`, `811 01`,
 * `SW1A 1`, `SW1A`, `D02`, `VLT`). Written by `etl:postcodes`, which replaces a market's rows
 * whole; never shown as such.
 */
export const postcodes = directory.table(
	"postcodes",
	{
		country: text().notNull(),
		code: text().notNull(),
		/** The town the source names the postcode after, when the place below is unknown. */
		name: text(),
		/** The mean of the source's points for the code (its localities, its units). */
		location: geographyPoint().notNull(),
		/** The place of the market the postcode is in, as `etl:postcodes` placed it. */
		placeId: integer().references(() => places.id, { onDelete: "set null" }),
		/** `geonames` or `gb-codepoint`. */
		source: text().notNull(),
		updatedAt: updatedAt(),
	},
	(table) => [
		primaryKey({ columns: [table.country, table.code] }),
		// The codes starting with a prefix (`code LIKE '00-00%'`), whatever the collation.
		index("postcodes_code_prefix_idx").on(table.country, table.code.op("text_pattern_ops")),
		index("postcodes_place_idx").on(table.placeId),
	],
);

// ---------------------------------------------------------------------------
// Practitioners
// ---------------------------------------------------------------------------

/**
 * One person, identified by a national id (RPPS in France).
 * Import-owned columns: identity, profession, specialty, Ameli fields, source_*.
 * App-owned or computed columns: slug (set once), status, claim_status,
 * owner_org_id, indexable, next_free_at.
 */
export const practitioners = directory.table(
	"practitioners",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		// --- import-owned ---
		country: text().notNull().default("FR"),
		idScheme: text().notNull().default("RPPS"),
		nationalId: text().notNull(),
		/** `8` + RPPS: the identifier returned by Pro Santé Connect. */
		nationalPpId: text(),
		civilityCode: text(),
		/** Exercise title code (DR, PR…). */
		titleCode: text(),
		firstName: text().notNull(),
		lastName: text().notNull(),
		/** Names exactly as published by the source. */
		firstNameSource: text().notNull(),
		lastNameSource: text().notNull(),
		professionCode: text().notNull(),
		categoryCode: text(),
		primarySpecialtyCode: text(),
		/** Listing slug derived from profession and primary specialty. */
		listingSlug: text(),
		primaryPlaceId: integer().references(() => places.id),
		sourceHash: text(),
		qualificationsHash: text(),
		sourceSeenAt: timestamp({ withTimezone: true }),
		/** Consecutive import runs in which the person was absent from the source. */
		missingRuns: smallint().notNull().default(0),
		removedAt: timestamp({ withTimezone: true }),
		/**
		 * A removed page that its source now lists as part of another place (a Walloon home's site at
		 * the home's own address, #280): its URL answers a permanent redirect to that place's page.
		 */
		mergedIntoId: integer().references((): AnyPgColumn => practitioners.id, {
			onDelete: "set null",
		}),
		billingSector: text(),
		optam: text(),
		carteVitale: boolean(),
		apcv: boolean(),
		ameliMatchedAt: timestamp({ withTimezone: true }),
		// --- app-owned or computed ---
		/** Canonical path segment `{prenom-nom}-{rpps}`, assigned once at creation. */
		slug: text().notNull(),
		status: text().notNull().default("active"),
		claimStatus: text().notNull().default("unclaimed"),
		ownerOrgId: text(),
		indexable: boolean().notNull().default(false),
		/** Next free slot, denormalized by the booking module for result cards. */
		nextFreeAt: timestamp({ withTimezone: true }),
		/**
		 * Set while a removal request (GDPR art. 21) on an unclaimed page is being
		 * checked: the page is hidden at once (not indexable, out of listings,
		 * searches and sitemaps). The import keeps it hidden and cannot clear it.
		 */
		withheldAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("practitioners_national_id_uq").on(table.country, table.idScheme, table.nationalId),
		uniqueIndex("practitioners_slug_uq").on(table.slug),
		index("practitioners_primary_place_idx").on(table.primaryPlaceId),
		// The purge deletes practitioners: their merged pages' pointers are found by this index.
		index("practitioners_merged_into_idx")
			.on(table.mergedIntoId)
			.where(sql`${table.mergedIntoId} IS NOT NULL`),
		// The few pages withheld while an objection is checked: read at each download of the open
		// data files.
		index("practitioners_withheld_idx")
			.on(table.country, table.idScheme, table.nationalId)
			.where(sql`${table.withheldAt} IS NOT NULL`),
		index("practitioners_listing_idx")
			.on(table.listingSlug, table.primaryPlaceId)
			.where(sql`${table.indexable}`),
		check(
			"practitioners_status_check",
			sql`${table.status} in ('active', 'removed', 'suppressed')`,
		),
		check(
			"practitioners_claim_status_check",
			sql`${table.claimStatus} in ('unclaimed', 'pending', 'claimed')`,
		),
	],
);

/** Specialties, competences, capacities and diplomas (import-owned). */
export const practitionerQualifications = directory.table(
	"practitioner_qualifications",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		/** `savoir_faire` or `diploma`. */
		source: text().notNull(),
		/** Source type code: S, CEX, PAC, C, CAPA, DNQ… for skills; DE, CES… for diplomas. */
		typeCode: text().notNull(),
		code: text().notNull(),
		label: text(),
		createdAt: createdAt(),
	},
	(table) => [
		uniqueIndex("practitioner_qualifications_uq").on(
			table.practitionerId,
			table.source,
			table.typeCode,
			table.code,
		),
	],
);

/**
 * Owner-owned page content. Never written by the import. Every text is plain
 * text (no HTML, no Markdown): pages print it as text.
 */
export const practitionerProfiles = directory.table("practitioner_profiles", {
	practitionerId: integer()
		.primaryKey()
		.references(() => practitioners.id, { onDelete: "cascade" }),
	/** Storage key of the re-encoded photo (`photos/{random}.webp`). */
	photoKey: text(),
	headline: text(),
	bio: text(),
	/** ISO 639-1 codes. */
	languages: text().array().notNull().default(sql`'{}'::text[]`),
	/** Owner's statement, prefilled from Ameli (`0`…`3`, as in practitioners). */
	billingSector: text(),
	/** `{ items: [{ label, amount, maxAmount? }], note? }`, amounts in euros. */
	fees: jsonb(),
	optam: text(),
	carteVitale: boolean(),
	/** `card`, `cash`, `cheque`, `transfer`. */
	paymentMethods: text().array().notNull().default(sql`'{}'::text[]`),
	/** `{ stepFree?, lift?, parking?, notes? }`. */
	accessibility: jsonb(),
	website: text(),
	/**
	 * The number a structure states for its page (E.164), shown instead of its register's. Null on a
	 * practitioner's page, whose numbers are their places'. Never a number to call back for a claim.
	 */
	phone: text(),
	showPhone: boolean().notNull().default(true),
	expertises: text().array().notNull().default(sql`'{}'::text[]`),
	/** Owner fields hidden on the public page (`photo`, `headline`, `bio`, `languages`…). */
	hiddenFields: text().array().notNull().default(sql`'{}'::text[]`),
	/** Set by the last onboarding step: until then the public page shows registry facts only. */
	publishedAt: timestamp({ withTimezone: true }),
	createdAt: createdAt(),
	updatedAt: updatedAt(),
});

/** Former practitioner slugs (owner-owned): they redirect with a 308. */
export const practitionerSlugAliases = directory.table(
	"practitioner_slug_aliases",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		slug: text().notNull(),
		createdAt: createdAt(),
	},
	(table) => [uniqueIndex("practitioner_slug_aliases_slug_uq").on(table.slug)],
);

/** GDPR objections and takedowns: the import skips them and the page answers 404. */
export const suppressions = directory.table(
	"suppressions",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		country: text().notNull().default("FR"),
		idScheme: text().notNull().default("RPPS"),
		nationalId: text().notNull(),
		reason: text().notNull(),
		createdBy: text(),
		createdAt: createdAt(),
	},
	(table) => [
		uniqueIndex("suppressions_national_id_uq").on(table.country, table.idScheme, table.nationalId),
	],
);

// ---------------------------------------------------------------------------
// Sites and activities
// ---------------------------------------------------------------------------

/** A place of practice: registry structure, FINESS establishment or owner-added place. */
export const sites = directory.table(
	"sites",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		/** `ans`, `finess` or `owner`. */
		source: text().notNull(),
		/** Stable source id (ANS: "Identifiant technique de la structure"). */
		sourceKey: text().notNull(),
		kind: text().notNull(),
		sectorCode: text(),
		name: text(),
		legalName: text(),
		tradeName: text(),
		addressLine: text(),
		addressComplement: text(),
		distribution: text(),
		postcode: text(),
		/** Commune code as published (may be a whole PLM city or missing). */
		communeCode: text(),
		communeLabel: text(),
		countryCode: text(),
		/** Resolved commune or arrondissement. */
		placeId: integer().references(() => places.id),
		location: geographyPoint(),
		/** `address`, `street` or `city`. */
		geoPrecision: text(),
		/** `finess`, `geocoder` or `centroid`. */
		geoSource: text(),
		/**
		 * BAN label of the address ("34 Avenue du Général Sarrail 75016 Paris"),
		 * when the geocoder matched it with a high score in the site's own commune.
		 */
		geoLabel: text(),
		/**
		 * The street line as displayed: the registry's number with the BAN's
		 * (accented) street name, when they name the same street. Null otherwise;
		 * `addressLine` stays the registry text, the source and the fallback.
		 */
		geoAddressLine: text(),
		addressHash: text(),
		phone: text(),
		phone2: text(),
		fax: text(),
		/** `direct` or `switchboard` (number shared by many practitioners). */
		phoneKind: text(),
		email: text(),
		siret: text(),
		siren: text(),
		finessEt: text(),
		finessEj: text(),
		finessName: text(),
		finessCategoryCode: text(),
		/**
		 * France, an establishment's own place (`source = 'finess'`, #323): the listings of the
		 * specialties Ameli's list of health centres says it offers (`medecin-generaliste`,
		 * `chirurgien-dentiste`…), when the centre matches; null elsewhere.
		 */
		ameliSpecialties: text().array(),
		/** Public slug `{name}-{finess}`, for establishments only, set once. */
		slug: text(),
		sourceHash: text(),
		sourceSeenAt: timestamp({ withTimezone: true }),
		removedAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("sites_source_key_uq").on(table.source, table.sourceKey),
		uniqueIndex("sites_slug_uq").on(table.slug),
		index("sites_place_idx").on(table.placeId),
		index("sites_finess_et_idx").on(table.finessEt),
		index("sites_location_idx").using("gist", table.location),
		index("sites_sitemap_idx")
			.on(table.id)
			.where(sql`${table.slug} is not null and ${table.removedAt} is null`),
		check(
			"sites_kind_check",
			sql`${table.kind} in ('office', 'health_center', 'hospital', 'locum', 'non_clinical')`,
		),
		check("sites_geo_precision_check", sql`${table.geoPrecision} in ('address', 'street', 'city')`),
	],
);

/** Practitioner <-> site link with mode, role, sector and derived practice kind. */
export const activities = directory.table(
	"activities",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		/** Null for a locum without a fixed place. */
		siteId: integer().references(() => sites.id),
		source: text().notNull(),
		/** Hash of (RPPS, structure, mode, role, sector, genre). */
		sourceKey: text().notNull(),
		modeCode: text(),
		roleCode: text(),
		sectorCode: text(),
		genreCode: text(),
		skillTypeCode: text(),
		skillCode: text(),
		registrationAuthority: text(),
		practiceKind: text().notNull(),
		/**
		 * The listing this place is in, when it is not the practitioner's own: a Polish
		 * establishment's place is listed by its own cells (a laboratory network's GP clinic among
		 * the GP clinics, #283). Null everywhere else: the practitioner's `listing_slug`.
		 */
		listingSlug: text(),
		isPrimary: boolean().notNull().default(false),
		/** App-owned: hidden by the practitioner on the public page. */
		hidden: boolean().notNull().default(false),
		/**
		 * France: the phone the Ameli directory gives for this practitioner at this street
		 * address (E.164), set by the import's strict Ameli matching (#290). Shown only where the
		 * registry publishes no phone for the site, with Ameli as its source; never a claim's
		 * callback number (`registryPhones` reads the site's registry phone).
		 */
		ameliPhone: text(),
		sourceHash: text(),
		sourceSeenAt: timestamp({ withTimezone: true }),
		removedAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("activities_source_key_uq").on(table.source, table.sourceKey),
		index("activities_practitioner_idx").on(table.practitionerId),
		index("activities_site_idx").on(table.siteId),
		check(
			"activities_practice_kind_check",
			sql`${table.practiceKind} in ('office', 'health_center', 'hospital', 'locum', 'non_clinical')`,
		),
	],
);

// ---------------------------------------------------------------------------
// Import bookkeeping
// ---------------------------------------------------------------------------

/** One row per import run: scope, files (size, sha256), stats, guards. */
export const etlRuns = directory.table(
	"etl_runs",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		source: text().notNull(),
		/** running, succeeded, failed, blocked, skipped, dry_run. */
		status: text().notNull(),
		scope: jsonb().notNull(),
		dryRun: boolean().notNull().default(false),
		approvedRunId: integer(),
		files: jsonb(),
		stats: jsonb(),
		guards: jsonb(),
		error: text(),
		peakRssBytes: bigint({ mode: "number" }),
		startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		finishedAt: timestamp({ withTimezone: true }),
	},
	(table) => [index("etl_runs_source_status_idx").on(table.source, table.status, table.id)],
);

// ---------------------------------------------------------------------------
// On-duty pharmacies (import-owned, refreshed every hour by `etl:duty`)
// ---------------------------------------------------------------------------

/**
 * The periods a pharmacy is on duty, from its authority's rota (`packages/etl/src/duty`): one row
 * per slot, in UTC. Kept apart from the pages on purpose: it changes every hour and never touches
 * `practitioners`, `sites` or the read models, so the pages' circuit breakers never count it.
 *
 * Each run of a source replaces its slots that start in its window (yesterday to two weeks ahead,
 * in the rota's time zone) in one transaction, and deletes those that ended more than seven days
 * ago. A slot is linked to the pharmacy's page when the rota names it without doubt
 * (`practitioner_id`), and always placed (`place_id`): a row that cannot be placed is quarantined.
 * Name, address and telephone are the rota's, never a person's.
 */
export const pharmacyDuty = directory.table(
	"pharmacy_duty",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		/** ISO 3166-1 alpha-2 code of the market. */
		country: text().notNull(),
		/** The duty source (`cy-diimereyonta`), as `RegistrySource.id`. */
		source: text().notNull(),
		/** The pharmacy in the source: its official number, else a key of its address. */
		sourceKey: text().notNull(),
		/** The pharmacy's page, when the rota names it without doubt. */
		practitionerId: integer().references(() => practitioners.id, { onDelete: "set null" }),
		placeId: integer()
			.notNull()
			.references(() => places.id, { onDelete: "cascade" }),
		/** As a page prints it, built from the rota's address (never a person's name). */
		name: text().notNull(),
		address: text(),
		/** The pharmacy's own telephone number (E.164), never a home or mobile number. */
		phonePublic: text(),
		startsAt: timestamp({ withTimezone: true }).notNull(),
		endsAt: timestamp({ withTimezone: true }).notNull(),
		/** night, weekend, holiday or day (`DUTY_KINDS` in `@apercura/core/duty`). */
		kind: text().notNull(),
		/** When the run that wrote the row read its source. */
		fetchedAt: timestamp({ withTimezone: true }).notNull(),
		runId: integer()
			.notNull()
			.references(() => etlRuns.id),
	},
	(table) => [
		uniqueIndex("pharmacy_duty_source_key_uq").on(table.source, table.sourceKey, table.startsAt),
		index("pharmacy_duty_place_time_idx").on(
			table.country,
			table.placeId,
			table.startsAt,
			table.endsAt,
		),
		index("pharmacy_duty_practitioner_idx").on(table.practitionerId, table.startsAt),
		check("pharmacy_duty_period_check", sql`${table.endsAt} > ${table.startsAt}`),
		check("pharmacy_duty_kind_check", sql`${table.kind} in ('night', 'weekend', 'holiday', 'day')`),
	],
);

/**
 * One row per attempt of a release task (`packages/etl/src/release-tasks/`): the one-off data
 * operations a deploy needs, run by `etl:release-tasks` from the scheduler.
 */
export const releaseTaskRuns = directory.table(
	"release_task_runs",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		/** The task's stable id (`RELEASE_TASKS`, one file per task). */
		taskId: text().notNull(),
		attempt: integer().notNull(),
		/** running, succeeded, failed, blocked, skipped, interrupted. */
		status: text().notNull(),
		/** The command as run, without the database URL (e.g. `etl:no --force`). */
		command: text().notNull(),
		startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		finishedAt: timestamp({ withTimezone: true }),
		exitCode: integer(),
		/** The import run (`etl_runs`) the attempt ended on, if it started one. */
		etlRunId: integer(),
		/** The blocked run it approved within the task's bound, if any. */
		approvedRunId: integer(),
		detail: text(),
	},
	(table) => [
		uniqueIndex("release_task_runs_task_attempt_uq").on(table.taskId, table.attempt),
		check(
			"release_task_runs_status_check",
			sql`${table.status} in ('running', 'succeeded', 'failed', 'blocked', 'skipped', 'interrupted')`,
		),
	],
);

/** Geocoder results keyed by normalized address (`line|postcode|citycode`). */
export const geocodeCache = directory.table("geocode_cache", {
	addressKey: text().primaryKey(),
	latitude: doublePrecision(),
	longitude: doublePrecision(),
	score: real(),
	resultType: text(),
	resultCitycode: text(),
	/** `address`, `street`, `city` or null when the address was not found. */
	precision: text(),
	/** BAN label of the result and its parts ("34 Avenue du Général Sarrail 75016 Paris"). */
	resultLabel: text(),
	resultHousenumber: text(),
	resultName: text(),
	resultStreet: text(),
	resultPostcode: text(),
	resultCity: text(),
	/**
	 * True when the row was written with the label columns above. Rows cached
	 * before they existed are geocoded again once, by the next online import.
	 */
	withLabels: boolean().notNull().default(false),
	provider: text().notNull(),
	geocodedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/**
 * Mirror of the taxonomy in `packages/core`, rewritten by each import so SQL
 * can join on it. `specialty_code` is '' for "no specialty".
 */
export const taxonomyListingSlugs = directory.table(
	"taxonomy_listing_slugs",
	{
		professionCode: text().notNull(),
		specialtyCode: text().notNull(),
		listingSlug: text().notNull(),
	},
	(table) => [primaryKey({ columns: [table.professionCode, table.specialtyCode] })],
);

/** Ameli specialty code -> compatible listing slugs (strict Ameli matching). */
export const taxonomyAmeliSpecialties = directory.table(
	"taxonomy_ameli_specialties",
	{
		ameliCode: text().notNull(),
		listingSlug: text().notNull(),
	},
	(table) => [primaryKey({ columns: [table.ameliCode, table.listingSlug] })],
);

// ---------------------------------------------------------------------------
// Read models (computed, written only when content_hash changes)
// ---------------------------------------------------------------------------

export const practitionerPages = directory.table(
	"practitioner_pages",
	{
		practitionerId: integer()
			.primaryKey()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		/** Market of the practitioner (`practitioners.country`). */
		country: text().notNull().default("FR"),
		slug: text().notNull(),
		listingSlug: text(),
		departmentCode: text(),
		payload: jsonb().notNull(),
		indexable: boolean().notNull(),
		contentHash: text().notNull(),
		contentUpdatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("practitioner_pages_sitemap_idx")
			.on(table.departmentCode, table.practitionerId)
			.where(sql`${table.indexable}`),
		index("practitioner_pages_country_idx")
			.on(table.country, table.practitionerId)
			.where(sql`${table.indexable}`),
	],
);

/** Listing pages: specialty x (country | department | commune | arrondissement). */
export const landingPages = directory.table(
	"landing_pages",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		/** `{listing slug}:{place id | lowercase country}` (`kardiologie:at`, `cardiologue:fr`). */
		key: text().notNull(),
		/** Market of the listing. */
		country: text().notNull().default("FR"),
		listingSlug: text().notNull(),
		placeId: integer().references(() => places.id, { onDelete: "cascade" }),
		practitionerCount: integer().notNull(),
		payload: jsonb().notNull(),
		indexable: boolean().notNull(),
		contentHash: text().notNull(),
		contentUpdatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("landing_pages_key_uq").on(table.key),
		index("landing_pages_sitemap_idx").on(table.id).where(sql`${table.indexable}`),
		index("landing_pages_country_idx").on(table.country, table.id).where(sql`${table.indexable}`),
	],
);

/**
 * How many distinct practitioners (Poland: establishments) a place lists, all listings together,
 * and the market (`place_id` null): the count of a place hub, of a place's tile on a market's
 * home and directory, and of the directory's lead. Summing a place's `landing_pages` counts would
 * count twice a page listed under two kinds there (a Polish establishment's places are listed by
 * their own kinds, #283), and the market's sum would count a page once in every place it has a
 * site in. Rebuilt with the listings by `directory.refresh_landing_pages`.
 */
export const placeCounts = directory.table("place_counts", {
	/** `{place id | lowercase country}`, as the end of a `landing_pages` key. */
	key: text().primaryKey(),
	country: text().notNull(),
	placeId: integer().references(() => places.id, { onDelete: "cascade" }),
	practitionerCount: integer().notNull(),
});

/**
 * Rebuilds of the listing counts (`directory.refresh_landing_pages`) the app could not run at
 * once because an import held its lock (a removal confirmed during an import): one row per
 * cache tag to expire after the rebuild (the listings concerned and the sitemaps). `jobs:tick
 * landing-counts` rebuilds the counts once the lock is free, then deletes the rows and sends
 * the tags. Tags only, nothing about the person.
 */
export const landingRefreshRequests = directory.table("landing_refresh_requests", {
	tag: text().primaryKey(),
	requestedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Search documents. `name_norm` is precomputed: `unaccent` cannot be indexed. */
export const searchDocs = directory.table(
	"search_docs",
	{
		practitionerId: integer()
			.primaryKey()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		/** Market of the practitioner: a search never mixes two markets. */
		country: text().notNull().default("FR"),
		nameNorm: text().notNull(),
		listingSlug: text(),
		placeIds: integer().array().notNull().default(sql`'{}'::integer[]`),
		location: geographyPoint(),
		payload: jsonb().notNull(),
		indexable: boolean().notNull(),
		contentHash: text().notNull(),
		contentUpdatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		// The names of one market (#288): each lookup reads only its market's candidates, never
		// those of the other markets, which a small market's lookup fetched by the thousand.
		index("search_docs_name_market_trgm_idx")
			.using("gin", sql`${table.nameNorm} gin_trgm_ops`, sql`(ARRAY[${table.country}])`)
			.where(sql`${table.indexable}`),
		// The establishments' names alone (a facility market's, with no first name): what the
		// initials of a name ("A. Gemelli") are looked up in, never every person's.
		index("search_docs_facility_name_trgm_idx")
			.using("gin", sql`${table.nameNorm} gin_trgm_ops`, sql`(ARRAY[${table.country}])`)
			.where(sql`${table.indexable} AND coalesce(${table.payload}->>'firstName', '') = ''`),
		index("search_docs_location_idx").using("gist", table.location),
		index("search_docs_place_ids_idx").using("gin", table.placeIds),
	],
);

/** Cache tags to invalidate, drained after the import commits. */
export const invalidationOutbox = directory.table(
	"invalidation_outbox",
	{
		id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
		tag: text().notNull(),
		runId: integer(),
		attempts: integer().notNull().default(0),
		lastError: text(),
		createdAt: createdAt(),
	},
	(table) => [uniqueIndex("invalidation_outbox_tag_uq").on(table.tag)],
);

/**
 * The cache warm-up's cursor (`jobs:tick warm`): one row, the walk of every sitemap URL it
 * has reached. `generation` is the build and the last successful import it walks for; a new
 * one, or `restart_requested_at` (set by the import after it drains the outbox), starts the
 * walk over.
 */
export const cacheWarmup = directory.table(
	"cache_warmup",
	{
		id: smallint().primaryKey().default(1),
		generation: text().notNull().default(""),
		/** Unit of the walk reached (`pages`, `listes-0`, `praticiens-3`…) and the offset in it. */
		unit: text(),
		position: integer().notNull().default(0),
		warmed: bigint({ mode: "number" }).notNull().default(0),
		errors: bigint({ mode: "number" }).notNull().default(0),
		startedAt: timestamp({ withTimezone: true }),
		completedAt: timestamp({ withTimezone: true }),
		restartRequestedAt: timestamp({ withTimezone: true }),
		updatedAt: updatedAt(),
	},
	(table) => [check("cache_warmup_single_row_check", sql`${table.id} = 1`)],
);
