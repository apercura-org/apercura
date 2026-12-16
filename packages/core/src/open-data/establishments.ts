import { openDataCsvLine } from "./csv";
import { OPEN_DATA_SOURCES, type OpenDataSource, redistributableSource } from "./sources";

/*
 * France's file of establishments: one row per establishment that has a page of its own, with what
 * the registers say of it. Nothing its owner stated, no telephone number, no internal identifier.
 */

export interface EstablishmentRow {
	finess: string;
	name: string;
	kind: string;
	category_code: string | null;
	address: string | null;
	postcode: string | null;
	town: string | null;
	commune_code: string | null;
	commune_name: string | null;
	department_code: string | null;
	department_name: string | null;
	region_code: string | null;
	region_name: string | null;
	latitude: number | null;
	longitude: number | null;
	location_precision: "establishment" | "commune" | null;
	care_offered: string | null;
	page_url: string;
	source_date: string;
}

export interface EstablishmentField {
	readonly name: keyof EstablishmentRow;
	readonly type: "string" | "number" | "date" | "uri";
	/** The source the value comes from; null for what the directory makes itself. */
	readonly source: string | null;
	readonly description: string;
}

/** Every field, in the order of the file. */
export const ESTABLISHMENT_FIELDS: readonly EstablishmentField[] = [
	{
		name: "finess",
		type: "string",
		source: "finess",
		description: "FINESS number of the establishment (ET), 9 characters. Primary key.",
	},
	{
		name: "name",
		type: "string",
		source: "finess",
		description: "Name, as the register writes it.",
	},
	{
		name: "kind",
		type: "string",
		source: "finess",
		description:
			"Kind of establishment in the directory (pharmacie, ehpad, laboratoire…), from its category.",
	},
	{
		name: "category_code",
		type: "string",
		source: "finess",
		description: "Category of establishment of the register (nomenclature TRE_R66).",
	},
	{
		name: "address",
		type: "string",
		source: "finess",
		description: "Street line of the address.",
	},
	{ name: "postcode", type: "string", source: "finess", description: "Postcode, 5 digits." },
	{
		name: "town",
		type: "string",
		source: "finess",
		description: "Town of the postal address, as the register writes it.",
	},
	{
		name: "commune_code",
		type: "string",
		source: "geo-api",
		description:
			"INSEE code of the current commune, or of the municipal arrondissement in Paris, Lyon and Marseille.",
	},
	{
		name: "commune_name",
		type: "string",
		source: "geo-api",
		description: "Name of that commune or arrondissement.",
	},
	{
		name: "department_code",
		type: "string",
		source: "geo-api",
		description: "INSEE code of the department.",
	},
	{
		name: "department_name",
		type: "string",
		source: "geo-api",
		description: "Name of the department.",
	},
	{
		name: "region_code",
		type: "string",
		source: "geo-api",
		description: "INSEE code of the region.",
	},
	{ name: "region_name", type: "string", source: "geo-api", description: "Name of the region." },
	{
		name: "latitude",
		type: "number",
		source: "finess",
		description: "Latitude, WGS 84, in decimal degrees.",
	},
	{
		name: "longitude",
		type: "number",
		source: "finess",
		description: "Longitude, WGS 84, in decimal degrees.",
	},
	{
		name: "location_precision",
		type: "string",
		source: "finess",
		description:
			"establishment: the point the register gives. commune: the centre of the commune, for want of a point.",
	},
	{
		name: "care_offered",
		type: "string",
		source: "ameli-cds",
		description:
			"For a health centre, the care it offers according to the health insurance directory, separated by |.",
	},
	{
		name: "page_url",
		type: "uri",
		source: null,
		description: "Address of the establishment's page.",
	},
	{
		name: "source_date",
		type: "date",
		source: null,
		description: "Date of the FINESS file the row was read from.",
	},
];

/**
 * The source that gave a place its point (`directory.sites.geo_source`). A point of any other
 * origin, the geocoder's included, is left out of the files.
 */
export const POINT_SOURCES: Readonly<Record<string, string>> = {
	finess: "finess",
	centroid: "geo-api",
};

/** The origins of a point a market's files may print. */
export const publishedPointSources = (
	country: string,
	sources: readonly OpenDataSource[] = OPEN_DATA_SOURCES,
): string[] =>
	Object.entries(POINT_SOURCES)
		.filter(([, source]) => redistributableSource(country, source, sources) !== null)
		.map(([origin]) => origin);

/** The fields a file may hold: those whose source may be given back. */
export const publishedFields = (
	sources: readonly OpenDataSource[] = OPEN_DATA_SOURCES,
): EstablishmentField[] =>
	ESTABLISHMENT_FIELDS.filter(
		(field) => field.source === null || redistributableSource("FR", field.source, sources) !== null,
	);

export const establishmentCsvHeader = (fields: readonly EstablishmentField[]): string =>
	openDataCsvLine(fields.map((field) => field.name));

export const establishmentCsvLine = (
	row: EstablishmentRow,
	fields: readonly EstablishmentField[],
): string => openDataCsvLine(fields.map((field) => row[field.name]));

/** The row as a GeoJSON feature (RFC 7946): longitude first, no geometry without a point. */
export function establishmentFeature(
	row: EstablishmentRow,
	fields: readonly EstablishmentField[],
): string {
	const { latitude, longitude } = row;
	const placed =
		latitude !== null &&
		longitude !== null &&
		fields.some((field) => field.name === "latitude") &&
		fields.some((field) => field.name === "longitude");
	return JSON.stringify({
		type: "Feature",
		id: row.finess,
		geometry: placed ? { type: "Point", coordinates: [longitude, latitude] } : null,
		properties: Object.fromEntries(
			fields
				.filter((field) => field.name !== "latitude" && field.name !== "longitude")
				.map((field) => [field.name, row[field.name]]),
		),
	});
}
