import { connection } from "next/server";
import { OWNER_SHOWS_PHONE } from "~/lib/owner-phone";
import { getSql, hasDatabaseUrl } from "~/server/db";
import { csvField } from "~/server/queries/osm-export";

/** ODbL derivative of the reviewed map selection, using imported public source fields. */
export async function GET() {
	await connection();
	if (!hasDatabaseUrl()) return new Response("Not found", { status: 404 });
	const sql = getSql();
	// The phone only where the page's owner shows it, as the page does (OWNER_SHOWS_PHONE).
	const rows = await sql`SELECT p.national_id, p.last_name_source, s.address_line, s.postcode,
		s.commune_label, ST_Y(s.location::geometry) AS latitude, ST_X(s.location::geometry) AS longitude,
		CASE WHEN ${sql.unsafe(OWNER_SHOWS_PHONE("p.id"))} THEN s.phone END AS phone
		FROM directory.practitioners p
		JOIN directory.activities a ON a.practitioner_id=p.id AND a.source='mt-osm' AND a.removed_at IS NULL
		JOIN directory.sites s ON s.id=a.site_id AND s.source='mt-osm'
		WHERE p.country='MT' AND p.id_scheme='MT-OSM' AND p.status='active' AND p.indexable
		ORDER BY p.national_id`;
	const body =
		[
			"osm_type,osm_id,osm_url,name,street,postcode,town,latitude,longitude,phone",
			...rows.map((r) =>
				[
					"node",
					String(r.national_id).slice(1),
					"https://www.openstreetmap.org/node/" + String(r.national_id).slice(1),
					r.last_name_source,
					r.address_line,
					r.postcode,
					r.commune_label,
					r.latitude,
					r.longitude,
					r.phone,
				]
					.map(csvField)
					.join(","),
			),
		].join("\r\n") + "\r\n";
	return new Response(body, {
		headers: {
			"content-type": "text/csv; charset=utf-8",
			"content-disposition": 'attachment; filename="apercura-mt-openstreetmap.csv"',
			"cache-control": "public, max-age=86400",
			link: '<https://opendatacommons.org/licenses/odbl/1-0/>; rel="license"',
		},
	});
}
