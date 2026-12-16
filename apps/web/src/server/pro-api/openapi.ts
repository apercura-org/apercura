import { API_COUNTRIES } from "@apercura/core/api";
import { siteOrigin } from "~/lib/site-url";
import { PRO_API_LIMITS } from "./config";

/*
 * The OpenAPI 3.1 description of `/api/v1`, written by hand: what a developer reads and generates
 * a client from. openapi.test.ts compares its schemas and parameters with ./schemas.ts, so a
 * field added there without a line here fails the tests.
 */

type Schema = Record<string, unknown>;

const text = (description: string): Schema => ({ type: "string", description });
const maybe = (description: string): Schema => ({ type: ["string", "null"], description });
const whole = (description: string): Schema => ({ type: "integer", description });
const maybeWhole = (description: string): Schema => ({ type: ["integer", "null"], description });
const maybeNumber = (description: string): Schema => ({ type: ["number", "null"], description });
const flag = (description: string): Schema => ({ type: "boolean", description });
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });

/** An object whose every field is always there: an unknown value is null, never left out. */
const object = (properties: Record<string, Schema>): Schema => ({
	type: "object",
	properties,
	required: Object.keys(properties),
	additionalProperties: false,
});

const record: Record<string, Schema> = {
	id: text("The number the register gives: an RPPS or a FINESS number in France."),
	register: text("The register the page comes from: RPPS, FR-FINESS, AT-WIEN…"),
	country: text("ISO 3166-1 alpha-2 code."),
	slug: text("The last segment of the page's address. Also accepted as an id."),
	url: text("The page on the website."),
	name: text("The name as the page prints it."),
	profession: object({
		code: text("The profession's code in the register."),
		label: maybe("Its name in the country's language."),
	}),
	listing: maybe("The listing the page is in, to use as the profession parameter."),
	locations: { type: "array", items: ref("Location"), description: "The places of practice." },
	distance_m: maybeWhole("Metres from the point asked; null without one."),
	updated_at: text("When the page last changed (ISO 8601)."),
};

const credited: Record<string, Schema> = {
	sources: {
		type: "array",
		items: ref("Credit"),
		description: "The sources of the answer. Print each attribution where you show the data.",
	},
	checked_on: maybe("The day the country's sources were last checked."),
};

const listOf = (item: string): Schema =>
	object({
		data: { type: "array", items: ref(item), description: "The rows of this page." },
		next_cursor: maybe("Send it back as cursor for the next page; null on the last one."),
		...credited,
	});

const SCHEMAS: Record<string, Schema> = {
	Credit: object({
		id: text("Stable identifier of the source."),
		name: text("The data set."),
		publisher: text("Who publishes it."),
		url: text("Where it is published."),
		licence: text("The licence it is reused under."),
		licence_url: maybe("The text of the licence."),
		attribution: text("The credit to print, in the publisher's own words when it gives them."),
		published_on: maybe("The date of the source's data, when its publisher gives one."),
	}),
	Location: object({
		name: maybe("The practice or establishment."),
		kind: text("office, health_center, hospital, locum or non_clinical."),
		address_line: maybe("Number and street."),
		address_complement: maybe("Building, floor, entrance."),
		postcode: maybe("The postcode."),
		town: maybe("The town the address writes."),
		place_id: maybeWhole("The place, as /places lists it."),
		department_code: maybe("The department's official code."),
		latitude: maybeNumber("WGS 84."),
		longitude: maybeNumber("WGS 84."),
		coordinates_precision: maybe(
			"What the coordinates point at: the address, the street, the town.",
		),
		phone: maybe("The public number (E.164). Null when none is published or its owner hides it."),
		phone_kind: maybe("direct, or switchboard for a number shared by several people."),
		finess: maybe("The establishment's FINESS number, in France."),
		primary: flag("Whether it is the main place of practice."),
	}),
	Billing: object({
		sector: maybe("France: 0 not contracted, 1, 2 (sector 1 with fees), 3 (sector 2)."),
		optam: maybe("France: the OPTAM option."),
		carte_vitale: { type: ["boolean", "null"], description: "France: takes the Carte Vitale." },
	}),
	Practitioner: object({
		...record,
		civility_code: maybe("The register's civility code."),
		title_code: maybe("The register's title code (DR, PR)."),
		first_name: text("First name."),
		last_name: text("Last name."),
		specialty_code: maybe("The main specialty's code in the register."),
		specialty: maybe("Its name in the country's language."),
		billing: { anyOf: [ref("Billing"), { type: "null" }] },
	}),
	Establishment: object({
		...record,
		category: maybe("The kind of establishment, in the country's language."),
	}),
	Place: object({
		id: whole("Use it as the place parameter."),
		country: text("ISO 3166-1 alpha-2 code."),
		kind: {
			type: "string",
			enum: ["region", "department", "commune", "arrondissement"],
			description: "The level of the place.",
		},
		code: text("The official code within the country (INSEE code in France)."),
		name: text("The name."),
		department_code: maybe("The code of its department."),
		region_code: maybe("The code of its region."),
		population: maybeWhole("The population, where the country's source gives it."),
	}),
	Duty: object({
		name: text("The pharmacy, as the rota names it."),
		kind: text("The kind of duty (day, night…)."),
		starts_at: text("Start (ISO 8601, UTC)."),
		ends_at: text("End (ISO 8601, UTC)."),
		on_duty_now: flag("Whether it is on duty at the time of the answer."),
		address: maybe("The address."),
		phone: maybe("The public number (E.164)."),
		town: text("The town."),
		place_id: whole("The place, as /places lists it."),
		department_code: maybe("The department's official code."),
		url: maybe("The pharmacy's page on the website."),
		source: text("The rota: the id of one of the sources."),
	}),
	PractitionerList: listOf("Practitioner"),
	PractitionerAnswer: object({ data: ref("Practitioner"), ...credited }),
	EstablishmentList: listOf("Establishment"),
	EstablishmentAnswer: object({ data: ref("Establishment"), ...credited }),
	PlaceList: listOf("Place"),
	DutyList: object({
		data: {
			type: "array",
			items: ref("Duty"),
			description: "Those on duty now first, then the next ones.",
		},
		time_zone: text("The time zone the rota's days are counted in."),
		...credited,
	}),
	Problem: object({
		type: text("Always about:blank."),
		title: text("The status in words."),
		status: whole("The HTTP status."),
		code: text("A stable code, for programs."),
		detail: text("What happened, for the developer."),
	}),
};

const parameter = (name: string, description: string, schema: Schema, required = false) => ({
	name,
	in: "query",
	required,
	description,
	schema,
});

const country = (countries: readonly string[], fallback?: string) =>
	parameter(
		"country",
		"The country to read.",
		{ type: "string", enum: [...countries], ...(fallback ? { default: fallback } : {}) },
		!fallback,
	);

const place = parameter("place", "Only there: the id of a place, from /places.", {
	type: "integer",
	minimum: 1,
});

const paging = [
	parameter("limit", "Rows of the answer.", {
		type: "integer",
		minimum: 1,
		maximum: PRO_API_LIMITS.maxPageSize,
		default: PRO_API_LIMITS.pageSize,
	}),
	parameter("cursor", "The next_cursor of the previous page, with the same filters.", {
		type: "string",
	}),
];

const search = (countries: readonly string[]) => [
	country(countries, "FR"),
	parameter("profession", "Only this listing, as a page's listing field gives it.", {
		type: "string",
	}),
	place,
	parameter("lat", "Latitude of a point (WGS 84). Goes with lon and radius_km.", {
		type: "number",
		minimum: -90,
		maximum: 90,
	}),
	parameter("lon", "Longitude of the point.", { type: "number", minimum: -180, maximum: 180 }),
	parameter("radius_km", "Distance around the point; the nearest come first.", {
		type: "number",
		minimum: 0.1,
		maximum: PRO_API_LIMITS.maxRadiusKm,
	}),
	...paging,
];

const id = {
	name: "id",
	in: "path",
	required: true,
	description: "The register's number (an RPPS, a FINESS number) or the page's slug.",
	schema: { type: "string" },
};

const problem = (description: string) => ({
	description,
	content: { "application/problem+json": { schema: ref("Problem") } },
});

const operation = (
	operationId: string,
	summary: string,
	parameters: readonly unknown[],
	answer: string,
	notFound: boolean,
) => ({
	get: {
		operationId,
		summary,
		parameters,
		responses: {
			"200": {
				description: "The answer, with an ETag to send back in If-None-Match.",
				headers: {
					ETag: { schema: { type: "string" } },
					"X-Quota-Limit": {
						description: "The key's requests per UTC day.",
						schema: { type: "integer" },
					},
					"X-Quota-Remaining": {
						description: "What is left of them today.",
						schema: { type: "integer" },
					},
				},
				content: { "application/json": { schema: ref(answer) } },
			},
			"304": { description: "Unchanged since the ETag sent. It counts as a request." },
			"400": problem("A parameter is unknown, repeated or malformed."),
			"401": problem("No valid key."),
			"403": problem("The key does not open this part of the API."),
			...(notFound ? { "404": problem("No such page or place.") } : {}),
			"429": problem("A quota is used up: see Retry-After."),
		},
	},
});

/** The whole document, for this deployment's address. */
export function openApiDocument() {
	return {
		openapi: "3.1.0",
		info: {
			title: "Apercura API",
			version: "1.0.0",
			description:
				"Read-only access to the health directory, built from public registers. Every answer names its sources and their licences: print their attributions where you show the data. Fields are only ever added within a version.",
		},
		servers: [{ url: `${siteOrigin()}/api/v1` }],
		security: [{ key: [] }],
		paths: {
			"/practitioners": operation(
				"listPractitioners",
				"Practitioners, by profession, place or distance",
				search(API_COUNTRIES.practitioners),
				"PractitionerList",
				true,
			),
			"/practitioners/{id}": operation(
				"getPractitioner",
				"One practitioner",
				[id, country(API_COUNTRIES.practitioners, "FR")],
				"PractitionerAnswer",
				true,
			),
			"/establishments": operation(
				"listEstablishments",
				"Establishments, by kind, place or distance",
				search(API_COUNTRIES.establishments),
				"EstablishmentList",
				true,
			),
			"/establishments/{id}": operation(
				"getEstablishment",
				"One establishment",
				[id, country(API_COUNTRIES.establishments, "FR")],
				"EstablishmentAnswer",
				true,
			),
			"/pharmacies-on-duty": operation(
				"listPharmaciesOnDuty",
				"Pharmacies on duty, now and over the next days",
				[country(API_COUNTRIES.duty), place],
				"DutyList",
				true,
			),
			"/places": operation(
				"listPlaces",
				"Places, by name or postcode, or all of them",
				[
					country(API_COUNTRIES.places, "FR"),
					parameter(
						"q",
						`A name or a postcode. At most ${PRO_API_LIMITS.namedPlaces} places, the best match first, with no next page.`,
						{ type: "string" },
					),
					...paging,
				],
				"PlaceList",
				false,
			),
		},
		components: {
			securitySchemes: {
				key: { type: "http", scheme: "bearer", description: "The key given to your organisation." },
			},
			schemas: SCHEMAS,
		},
	};
}
