import "server-only";
import { deOsmObject } from "@apercura/core/country";
import { OWNER_SHOWS_PHONE } from "~/lib/owner-phone";
import { getSql } from "~/server/db";

/** The export's columns, in order (`/exports/de-openstreetmap.csv`, #376). */
export const DE_OSM_EXPORT_COLUMNS = [
	"osm_type",
	"osm_id",
	"osm_url",
	"name",
	"kind",
	"fields",
	"street",
	"postcode",
	"city",
	"municipality_code",
	"latitude",
	"longitude",
	"phone",
	"website",
] as const;

export type DeOsmExportRow = {
	nationalId: string;
	name: string;
	kind: string | null;
	fields: string | null;
	street: string | null;
	postcode: string | null;
	city: string | null;
	municipalityCode: string | null;
	latitude: number | null;
	longitude: number | null;
	phone: string | null;
	website: string | null;
};

/** One CSV field (RFC 4180): quoted when it holds a comma, a quote or a line break. */
export function csvField(value: string | number | null | undefined): string {
	if (value === null || value === undefined) return "";
	const text = String(value);
	return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** A row of the export as a CSV line, ended by CRLF. */
export function deOsmExportLine(row: DeOsmExportRow): string {
	const object = deOsmObject(row.nationalId);
	return `${[
		object?.type,
		object?.id,
		object?.url,
		row.name,
		row.kind,
		row.fields,
		row.street,
		row.postcode,
		row.city,
		row.municipalityCode,
		row.latitude,
		row.longitude,
		row.phone,
		row.website,
	]
		.map(csvField)
		.join(",")}\r\n`;
}

/**
 * The export as a stream: its header, then each practice OpenStreetMap gave the German directory
 * that is listed today (active, not withheld), with what the import read from its object, never
 * what an owner added to the page, and its phone only where the page's owner shows it
 * (`OWNER_SHOWS_PHONE`). Read with a cursor, so the whole table never sits in memory.
 */
export function streamDeOsmExport(): ReadableStream<Uint8Array> {
	const encoder = new TextEncoder();
	return new ReadableStream<Uint8Array>({
		async start(controller) {
			try {
				controller.enqueue(encoder.encode(`${DE_OSM_EXPORT_COLUMNS.join(",")}\r\n`));
				const sql = getSql();
				const cursor = sql<DeOsmExportRow[]>`
					SELECT p.national_id AS "nationalId", p.last_name AS name, p.listing_slug AS kind,
						(SELECT string_agg(q.label, '; ' ORDER BY q.id)
							FROM directory.practitioner_qualifications q
							WHERE q.practitioner_id = p.id AND q.source = 'fachrichtung') AS fields,
						s.address_line AS street, s.postcode, s.commune_label AS city,
						pl.code AS "municipalityCode",
						round(ST_Y(s.location::geometry)::numeric, 7)::float8 AS latitude,
						round(ST_X(s.location::geometry)::numeric, 7)::float8 AS longitude,
						-- The phone only where the page's owner shows it, as the page does.
						CASE WHEN ${sql.unsafe(OWNER_SHOWS_PHONE("p.id"))} THEN s.phone END AS phone,
						(SELECT q.label FROM directory.practitioner_qualifications q
							WHERE q.practitioner_id = p.id AND q.source = 'website' LIMIT 1) AS website
					FROM directory.practitioners p
					JOIN directory.activities a ON a.practitioner_id = p.id AND a.source = 'de-osm'
						AND a.removed_at IS NULL
					JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
					LEFT JOIN directory.places pl ON pl.id = s.place_id AND pl.kind = 'commune'
					WHERE p.country = 'DE' AND p.id_scheme = 'DE-OSM' AND p.status = 'active'
						AND p.withheld_at IS NULL
					ORDER BY p.national_id
				`.cursor(2_000);
				for await (const rows of cursor) {
					controller.enqueue(encoder.encode(rows.map(deOsmExportLine).join("")));
				}
				controller.close();
			} catch (error) {
				controller.error(error);
			}
		},
	});
}
