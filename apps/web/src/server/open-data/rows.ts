import {
	type EstablishmentField,
	type EstablishmentRow,
	establishmentCsvHeader,
	establishmentCsvLine,
	establishmentFeature,
	publishedPointSources,
} from "@apercura/core/open-data";
import { FR_FINESS_SCHEME, FR_FINESS_SITE_SOURCE } from "@apercura/core/taxonomy";
import type { Sql } from "@apercura/db";

/** A transaction of the pool: both files are read in one, so they hold the same rows. */
export type Snapshot = Parameters<Parameters<Sql["begin"]>[1]>[0];

type ReadOptions = {
	/** Origin of the establishments' pages. */
	origin: string;
	sourceDate: string;
	batch: number;
};

/**
 * The establishments published today, as the registers describe them, a batch at a time. The same
 * people are left out as from the pages: a page withheld while an objection is checked, one
 * removed for good (the suppression is read too, in case the row outlived it), one hidden from
 * the listings, a place its owner hides. Only import-owned columns are read: nothing an owner
 * states reaches the file.
 */
async function* establishmentRows(
	tx: Snapshot,
	{ origin, sourceDate, batch }: ReadOptions,
): AsyncGenerator<EstablishmentRow[]> {
	const points = publishedPointSources("FR");
	const cursor = tx<EstablishmentRow[]>`
		SELECT p.national_id AS finess, coalesce(s.finess_name, s.name, p.last_name_source) AS name,
			p.listing_slug AS kind, s.finess_category_code AS category_code,
			s.address_line AS address, s.postcode, s.commune_label AS town,
			pl.code AS commune_code, pl.name AS commune_name,
			d.code AS department_code, d.name AS department_name,
			r.code AS region_code, r.name AS region_name,
			CASE WHEN s.geo_source = ANY(${points}::text[])
				THEN round(ST_Y(s.location::geometry)::numeric, 6)::float8 END AS latitude,
			CASE WHEN s.geo_source = ANY(${points}::text[])
				THEN round(ST_X(s.location::geometry)::numeric, 6)::float8 END AS longitude,
			CASE WHEN s.location IS NOT NULL AND s.geo_source = ANY(${points}::text[])
				THEN CASE s.geo_source WHEN 'centroid' THEN 'commune' ELSE 'establishment' END
				END AS location_precision,
			nullif(array_to_string(s.ameli_specialties, '|'), '') AS care_offered,
			${`${origin}/fr/etablissement/`}::text || p.slug AS page_url,
			${sourceDate}::text AS source_date
		FROM directory.practitioners p
		JOIN directory.activities a ON a.practitioner_id = p.id
			AND a.source = ${FR_FINESS_SITE_SOURCE} AND a.removed_at IS NULL AND NOT a.hidden
		JOIN directory.sites s ON s.id = a.site_id AND s.source = ${FR_FINESS_SITE_SOURCE}
			AND s.removed_at IS NULL
		LEFT JOIN directory.places pl ON pl.id = s.place_id
		LEFT JOIN directory.places d ON d.country = pl.country AND d.kind = 'department'
			AND d.code = pl.department_code
		LEFT JOIN directory.places r ON r.country = pl.country AND r.kind = 'region'
			AND r.code = pl.region_code
		WHERE p.country = 'FR' AND p.id_scheme = ${FR_FINESS_SCHEME} AND p.status = 'active'
			AND p.indexable AND p.withheld_at IS NULL
			AND NOT EXISTS (
				SELECT 1 FROM directory.suppressions x
				WHERE x.country = p.country AND x.id_scheme = p.id_scheme
					AND x.national_id = p.national_id
			)
		ORDER BY p.national_id
	`.cursor(batch);
	for await (const rows of cursor) yield rows;
}

const encoder = new TextEncoder();

/** The CSV file: UTF-8, its header, then a line per establishment. `onRows` counts them. */
export async function* establishmentsCsv(
	tx: Snapshot,
	fields: readonly EstablishmentField[],
	options: ReadOptions,
	onRows: (count: number) => void,
): AsyncGenerator<Uint8Array> {
	yield encoder.encode(establishmentCsvHeader(fields));
	for await (const rows of establishmentRows(tx, options)) {
		onRows(rows.length);
		yield encoder.encode(rows.map((row) => establishmentCsvLine(row, fields)).join(""));
	}
}

/** The GeoJSON file: one feature per line, so a reader can stream it too. */
export async function* establishmentsGeoJson(
	tx: Snapshot,
	fields: readonly EstablishmentField[],
	options: ReadOptions,
): AsyncGenerator<Uint8Array> {
	yield encoder.encode('{"type":"FeatureCollection","features":[');
	let separator = "\n";
	for await (const rows of establishmentRows(tx, options)) {
		yield encoder.encode(
			`${separator}${rows.map((row) => establishmentFeature(row, fields)).join(",\n")}`,
		);
		separator = ",\n";
	}
	yield encoder.encode("\n]}\n");
}
