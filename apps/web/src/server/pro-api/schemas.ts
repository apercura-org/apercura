import { API_COUNTRIES } from "@apercura/core/api";
import { z } from "zod";
import { PRO_API_LIMITS } from "./config";

/*
 * The fields of `/api/v1`, as its customers read them: never rename or remove one, only add
 * (docs/pro-api.md, "Versions"). ./openapi.ts describes them by hand, and openapi.test.ts holds
 * the two together.
 */

const text = z.string();
const maybe = z.string().nullable();

export const creditSchema = z.object({
	id: text,
	name: text,
	publisher: text,
	url: text,
	licence: text,
	licence_url: maybe,
	attribution: text,
	published_on: maybe,
});

export const locationSchema = z.object({
	name: maybe,
	kind: text,
	address_line: maybe,
	address_complement: maybe,
	postcode: maybe,
	town: maybe,
	place_id: z.number().int().nullable(),
	department_code: maybe,
	latitude: z.number().nullable(),
	longitude: z.number().nullable(),
	coordinates_precision: maybe,
	phone: maybe,
	phone_kind: maybe,
	finess: maybe,
	primary: z.boolean(),
});

const labelled = z.object({ code: text, label: maybe });

export const billingSchema = z.object({
	sector: maybe,
	optam: maybe,
	carte_vitale: z.boolean().nullable(),
});

const record = {
	id: text,
	register: text,
	country: text,
	slug: text,
	url: text,
	name: text,
	profession: labelled,
	listing: maybe,
	locations: z.array(locationSchema),
	distance_m: z.number().int().nullable(),
	updated_at: text,
};

export const practitionerSchema = z.object({
	...record,
	civility_code: maybe,
	title_code: maybe,
	first_name: text,
	last_name: text,
	specialty_code: maybe,
	specialty: maybe,
	billing: billingSchema.nullable(),
});

export const establishmentSchema = z.object({ ...record, category: maybe });

export const placeSchema = z.object({
	id: z.number().int(),
	country: text,
	kind: z.enum(["region", "department", "commune", "arrondissement"]),
	code: text,
	name: text,
	department_code: maybe,
	region_code: maybe,
	population: z.number().int().nullable(),
});

export const dutySchema = z.object({
	name: text,
	kind: text,
	starts_at: text,
	ends_at: text,
	on_duty_now: z.boolean(),
	address: maybe,
	phone: maybe,
	town: text,
	place_id: z.number().int(),
	department_code: maybe,
	url: maybe,
	source: text,
});

const credited = { sources: z.array(creditSchema), checked_on: maybe };

const listOf = <T extends z.ZodType>(item: T) =>
	z.object({ data: z.array(item), next_cursor: maybe, ...credited });

export const practitionerListSchema = listOf(practitionerSchema);
export const practitionerAnswerSchema = z.object({ data: practitionerSchema, ...credited });
export const establishmentListSchema = listOf(establishmentSchema);
export const establishmentAnswerSchema = z.object({ data: establishmentSchema, ...credited });
export const placeListSchema = listOf(placeSchema);
export const dutyListSchema = z.object({
	data: z.array(dutySchema),
	time_zone: text,
	...credited,
});

export const problemSchema = z.object({
	type: text,
	title: text,
	status: z.number().int(),
	code: text,
	detail: text,
});

export type ApiCreditField = z.infer<typeof creditSchema>;
export type ApiPractitioner = z.infer<typeof practitionerSchema>;
export type ApiEstablishment = z.infer<typeof establishmentSchema>;
export type ApiLocation = z.infer<typeof locationSchema>;
export type ApiPlace = z.infer<typeof placeSchema>;
export type ApiDuty = z.infer<typeof dutySchema>;

// The queries. Every value of a query string is text, hence the conversions.

const whole = (min: number, max: number) =>
	z
		.string()
		.regex(/^\d{1,10}$/)
		.transform(Number)
		.pipe(z.number().int().min(min).max(max));
const decimal = (min: number, max: number) =>
	z
		.string()
		.regex(/^-?\d{1,3}(\.\d{1,10})?$/)
		.transform(Number)
		.pipe(z.number().min(min).max(max));

const limit = whole(1, PRO_API_LIMITS.maxPageSize).default(PRO_API_LIMITS.pageSize);
const cursor = z.string().min(1).max(200).optional();
const placeId = whole(1, 2_147_483_647).optional();

const oneOf = (countries: readonly string[]) => z.enum(countries as readonly [string, ...string[]]);

const directoryQuery = (countries: readonly string[]) =>
	z
		.strictObject({
			country: oneOf(countries).default("FR"),
			/** The listing slug: `medecin-generaliste`. */
			profession: z
				.string()
				.regex(/^[\p{L}\p{N}-]{1,120}$/u)
				.optional(),
			place: placeId,
			lat: decimal(-90, 90).optional(),
			lon: decimal(-180, 180).optional(),
			radius_km: decimal(0.1, PRO_API_LIMITS.maxRadiusKm).optional(),
			limit,
			cursor,
		})
		.refine(
			(query) => {
				const given = [query.lat, query.lon, query.radius_km].filter((v) => v !== undefined);
				return given.length === 0 || given.length === 3;
			},
			{ message: "lat, lon and radius_km go together", path: ["radius_km"] },
		);

export const practitionersQuery = directoryQuery(API_COUNTRIES.practitioners);
export const establishmentsQuery = directoryQuery(API_COUNTRIES.establishments);
export const practitionerQuery = z.strictObject({
	country: oneOf(API_COUNTRIES.practitioners).default("FR"),
});
export const establishmentQuery = z.strictObject({
	country: oneOf(API_COUNTRIES.establishments).default("FR"),
});
export const dutyQuery = z.strictObject({
	/** No default: the rotas' countries do not include France. */
	country: oneOf(API_COUNTRIES.duty),
	place: placeId,
});
export const placesQuery = z.strictObject({
	country: oneOf(API_COUNTRIES.places).default("FR"),
	/** A name or a postcode; without it, every place, by id. */
	q: z.string().trim().min(2).max(100).optional(),
	limit,
	cursor,
});

export type DirectoryQuery = z.infer<typeof practitionersQuery>;
export type DutyQuery = z.infer<typeof dutyQuery>;
export type PlacesQuery = z.infer<typeof placesQuery>;
