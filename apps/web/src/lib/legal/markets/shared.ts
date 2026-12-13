import { countryAdapter, type RegistrySource } from "@apercura/core/country";
import { marketOf } from "~/i18n/locales";
import type { LegalFact } from "~/lib/legal";
import type {
	Block,
	FactRow,
	LegalContext,
	ProseRef,
	SectionSpec,
	SourceItem,
	SourceRow,
} from "~/lib/legal/pages";
import { LINKS } from "~/lib/links";
import { datedSources, sourceDatesLine } from "~/lib/source-dates";
import { getSwissRegistries } from "~/server/queries/swiss-coverage";

/*
 * The pieces most markets' pages share, so each market module says only what differs.
 */

/** The facts the legal notice prints (provider, editor and host), for its placeholder note. */
export const NOTICE_FACTS: LegalFact[] = [
	"publisherName",
	"publisherLegalForm",
	"publisherAddress",
	"publisherPhone",
	"contactEmail",
	"publisherRegistration",
	"publicationDirector",
	"hostName",
	"hostAddress",
	"hostPhone",
];

/** The facts the privacy notice prints. */
export const PRIVACY_FACTS: LegalFact[] = [
	"publisherName",
	"publisherAddress",
	"contactEmail",
	"dpoContact",
	"effectiveDate",
	"hostName",
	"smtpProvider",
];

/** The facts the terms print. */
export const TERMS_FACTS: LegalFact[] = ["publisherName", "effectiveDate", "contactEmail"];

/** The provider's identity: name, legal form, address, phone, email, registration, VAT number. */
export const providerFacts: Block = {
	kind: "facts",
	rows: [
		{ label: "fields.name", fact: "publisherName" },
		{ label: "fields.legalForm", fact: "publisherLegalForm" },
		{ label: "fields.address", fact: "publisherAddress" },
		{ label: "fields.phone", fact: "publisherPhone" },
		{ label: "fields.email", fact: "contactEmail", email: true },
		{ label: "fields.registration", fact: "publisherRegistration" },
		{ label: "fields.vatId", vatId: true },
	],
};

/** The host: name, address, phone. */
export const hostFacts: Block = {
	kind: "facts",
	rows: [
		{ label: "fields.hostName", fact: "hostName" },
		{ label: "fields.hostAddress", fact: "hostAddress" },
		{ label: "fields.hostPhone", fact: "hostPhone" },
	],
};

/** One fact row of a section: `label` over a `LEGAL_*` fact. */
export const facts = (...rows: FactRow[]): Block => ({ kind: "facts", rows });

/** The contact email, under `label`. */
export const contactFacts = (label = "fields.contact"): Block =>
	facts({ label, fact: "contactEmail", email: true });

/** The privacy notice's controller: name, address, email, DPO, effective date. */
export const controllerFacts: Block = facts(
	{ label: "fields.controller", fact: "publisherName" },
	{ label: "fields.address", fact: "publisherAddress" },
	{ label: "fields.email", fact: "contactEmail", email: true },
	{ label: "fields.dpo", fact: "dpoContact" },
	{ label: "fields.effectiveDate", fact: "effectiveDate" },
);

/** The privacy notice's recipients: the hosting provider and the email provider. */
export const recipientFacts: Block = facts(
	{ label: "fields.hostingProvider", fact: "hostName" },
	{ label: "fields.smtp", fact: "smtpProvider" },
);

/**
 * The privacy notice's technical error logs, the same on every market's page: what an error
 * report holds and never holds, why, where it is kept and for how long. The text lives once per
 * catalog (`Institutional.errorLogs`); where the law differs (UK GDPR, Switzerland's DSG), the
 * market's catalog words its own `basis`. The anchor follows the page's own (`error-logs`, or
 * the French and Austrian pages' words).
 */
export const errorLogsSection = (id = "error-logs"): SectionSpec => ({
	id,
	prose: ERROR_LOGS_PROSE,
});

/** The error logs' text, read from `Institutional.errorLogs` (one object, so tests can find it). */
export const ERROR_LOGS_PROSE = {
	heading: async (ctx: LegalContext) => (await ctx.messages("Institutional"))("errorLogs.heading"),
	body: async (ctx: LegalContext) => {
		const t = await ctx.messages("Institutional");
		return [
			...(t.raw("errorLogs.body") as string[]),
			t("errorLogs.basis"),
			t("errorLogs.storage"),
			t("errorLogs.retention"),
		];
	},
} satisfies ProseRef;

/**
 * The privacy notice's "no tracking" section (#316), the same on every market's page and the
 * same rules as the home's pillar and the about page: no cookie nor account to read and search,
 * no tracker nor third-party script, the theme the one thing kept on the device, the map tiles the
 * one other origin, health data never used for advertising, profiling or AI. Where the audience
 * measurement is on, one more paragraph points to its section, which follows it. The text lives
 * once per catalog (`Institutional.noTracking`); `e2e/no-tracking.spec.ts` checks it in a browser.
 */
export const noTrackingSection = (id = "no-tracking"): SectionSpec => ({
	id,
	prose: NO_TRACKING_PROSE,
});

/** The "no tracking" text, read from `Institutional.noTracking` (one object, so tests can find it). */
export const NO_TRACKING_PROSE = {
	heading: async (ctx: LegalContext) => (await ctx.messages("Institutional"))("noTracking.heading"),
	body: async (ctx: LegalContext) => {
		const t = await ctx.messages("Institutional");
		return [
			...(t.raw("noTracking.body") as string[]),
			...(ctx.env.audience ? [t("noTracking.audience")] : []),
		];
	},
} satisfies ProseRef;

/** The terms' service: the publisher and the effective date. */
export const serviceFacts: Block = facts(
	{ label: "fields.publisher", fact: "publisherName" },
	{ label: "fields.effectiveDate", fact: "effectiveDate" },
);

/** The accessibility statement's date. */
export const statementFacts: Block = facts({ label: "fields.date", statementDate: true });

/** The market's sources of the page being rendered. */
const registriesOf = (ctx: LegalContext) => countryAdapter(marketOf(ctx.locale)).registries;

/**
 * How old the market's sources are where their publishers date them (Cyprus's 2024–2025 list of
 * pharmacies, its March 2018 state lists): left out where every source is kept current.
 */
export const sourceDatesRow: FactRow = {
	label: async (ctx) => (await ctx.messages("Institutional"))("sourceDates.label"),
	when: (ctx) => datedSources(registriesOf(ctx)).length > 0,
	value: async (ctx) =>
		sourceDatesLine(
			await ctx.messages("Institutional"),
			ctx.locale,
			marketOf(ctx.locale) === "CH" ? await getSwissRegistries() : registriesOf(ctx),
		),
};

/**
 * The data page's first section: the dates of the last import and check, and of the sources
 * themselves where their publishers date them behind the import.
 */
/**
 * The audience measurement of the privacy pages (`sections.audience`), printed only where it is
 * on (~/lib/audience): a deployment without Umami does not describe a measurement it never makes.
 */
export const audienceSection = (id = "audience"): SectionSpec => ({
	id,
	prose: "audience",
	when: (ctx) => ctx.env.audience,
});

export const statusSection = (id = "updates"): SectionSpec => ({
	id,
	prose: { heading: "status.heading", body: ["status.body"] },
	blocks: [
		facts(
			{ label: "status.importedAt", importDate: "importedAt", empty: "status.notImportedValue" },
			{ label: "status.checkedAt", importDate: "checkedAt", empty: "status.notImportedValue" },
			sourceDatesRow,
		),
		{ kind: "importStatus" },
	],
});

/** A section of the data page read whole from its keys: `<key>.heading`, `.body`, `.list`. */
export const dataSection = (
	id: string,
	key: string,
	options: { list?: boolean; blocks?: Block[] } = {},
): SectionSpec => ({
	id,
	prose: {
		heading: `${key}.heading`,
		body: { raw: `${key}.body` },
		...(options.list ? { list: { raw: `${key}.list` } } : {}),
	},
	blocks: options.blocks,
});

/** The data page's report and removal sections, each with its form. */
export const formSections = (
	ids: { correct: string; remove: string } = { correct: "correct", remove: "remove" },
): SectionSpec[] => [
	dataSection(ids.correct, "correct", {
		list: true,
		blocks: [{ kind: "form", form: "report", prefix: "correct" }],
	}),
	dataSection(ids.remove, "remove", {
		blocks: [{ kind: "form", form: "removal", prefix: "remove" }],
	}),
];

/** The privacy notice's list of the market's sources, each with its attribution as published. */
export const registryList = (registries: readonly RegistrySource[]): Block => ({
	kind: "sourceList",
	items: () =>
		registries.map(
			(source): SourceItem => ({
				id: source.id,
				name: source.name,
				publisher: source.publisher,
				url: source.url,
				attribution: source.attribution ? { text: source.attribution } : null,
			}),
		),
});

/** A sources table with the usual columns, the last being how often each source changes. */
export const sourcesTable = (
	rows: (ctx: LegalContext) => SourceRow[] | Promise<SourceRow[]>,
	last = "sources.columns.frequency",
): Block => ({
	kind: "sourcesTable",
	caption: "sources.caption",
	columns: {
		source: "sources.columns.source",
		use: "sources.columns.use",
		licence: "sources.columns.licence",
		last,
	},
	rows,
});

/** The data page's sources section: its heading and line, the table, and what follows it. */
export const sourcesSection = (table: Block, after: Block[] = []): SectionSpec => ({
	id: "sources",
	prose: { heading: "sources.heading", body: ["sources.body"] },
	blocks: [table, ...after],
});

/**
 * A row of the sources table for a registry source: its use and frequency from
 * `sources.items.<id>`, its licence named by `licence`.
 */
export const registryRow = (
	ctx: LegalContext,
	source: RegistrySource,
	licence: { name: string; href: string },
	attribution: SourceRow["attribution"] = source.attribution ? { text: source.attribution } : null,
): SourceRow => ({
	key: source.id,
	name: source.name,
	publisher: source.publisher,
	href: source.url,
	use: ctx.t(`sources.items.${source.id}.use`),
	licence: licence.name,
	licenceHref: licence.href,
	attribution,
	last: ctx.t(`sources.items.${source.id}.frequency`),
});

/**
 * A row of the sources table for a rota of pharmacies on duty (`provides: ["duty"]`): one use and
 * one frequency for every rota of the market (`sources.duty.use`, `sources.duty.frequency`), its
 * publisher and name telling them apart.
 */
export const dutyRow = (
	ctx: LegalContext,
	source: RegistrySource,
	licence: { name: string; href: string },
	attribution: SourceRow["attribution"] = source.attribution ? { text: source.attribution } : null,
): SourceRow => ({
	key: source.id,
	name: source.name,
	publisher: source.publisher,
	href: source.url,
	use: ctx.t("sources.duty.use"),
	licence: licence.name,
	licenceHref: licence.href,
	attribution,
	last: ctx.t("sources.duty.frequency"),
});

/** The map's row: OpenStreetMap's contributors, under the ODbL named by `licenceKey`. */
export const mapRow = (ctx: LegalContext, licenceKey = "sources.odbl"): SourceRow => ({
	key: "map",
	name: ctx.t("sources.items.map.name"),
	publisher: ctx.t("sources.items.map.publisher"),
	href: LINKS.openStreetMap,
	use: ctx.t("sources.items.map.use"),
	licence: ctx.t(licenceKey),
	licenceHref: LINKS.odbl,
	attribution: null,
	last: ctx.t("sources.items.map.frequency"),
});

/** GeoNames' postal codes, credited as GeoNames asks (CC BY 4.0). */
export const GEONAMES_POSTCODES = {
	name: "GeoNames Postal Codes",
	publisher: "GeoNames (geonames.org)",
	href: "https://download.geonames.org/export/zip/",
	licence: "CC BY 4.0",
	licenceHref: "https://creativecommons.org/licenses/by/4.0/",
	attribution: "GeoNames, geonames.org (CC BY 4.0)",
} as const;

/**
 * The postcodes' row (#366): GeoNames' postal codes, the point of each postcode the search lists
 * the places of care nearest to (`etl:postcodes`), on every market's data page. Its name and its
 * publisher are GeoNames' own, in English; its use and how often it changes are the page's
 * (`sources.items.postcodes`).
 */
export const postcodesRow = (ctx: LegalContext): SourceRow => ({
	key: "postcodes",
	name: GEONAMES_POSTCODES.name,
	publisher: GEONAMES_POSTCODES.publisher,
	href: GEONAMES_POSTCODES.href,
	use: ctx.t("sources.items.postcodes.use"),
	licence: GEONAMES_POSTCODES.licence,
	licenceHref: GEONAMES_POSTCODES.licenceHref,
	attribution: { text: GEONAMES_POSTCODES.attribution },
	...(ctx.locale.startsWith("en") ? {} : { lang: "en" }),
	last: ctx.t("sources.items.postcodes.frequency"),
});
