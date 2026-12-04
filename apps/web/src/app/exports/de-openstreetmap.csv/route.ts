import { connection } from "next/server";
import { hasDatabaseUrl } from "~/server/db";
import { streamDeOsmExport } from "~/server/queries/osm-export";

/**
 * `/exports/de-openstreetmap.csv` (#376): the practices Germany's directory takes from
 * OpenStreetMap, as a CSV of what the import derived from each object (its OpenStreetMap type and
 * id, name, kind and fields, address, Gemeinde, point, phone, website). A derivative database of
 * OpenStreetMap's, offered under the Open Database License 1.0 as its share-alike clause asks; the
 * data page (`/de/daten#openstreetmap`) says so and links here. Read from the database at each
 * request, a page of rows at a time, and kept a day by caches: it changes once a month.
 */
export async function GET() {
	await connection();
	if (!hasDatabaseUrl()) return new Response("Not found", { status: 404 });
	return new Response(streamDeOsmExport(), {
		headers: {
			"content-type": "text/csv; charset=utf-8",
			"content-disposition": 'attachment; filename="apercura-de-openstreetmap.csv"',
			"cache-control": "public, max-age=86400",
			link: '<https://opendatacommons.org/licenses/odbl/1-0/>; rel="license"',
		},
	});
}
