/**
 * Writing the other names of a market's places (`directory.place_names`, migration 0040): the
 * names "Où ?" finds a place by when no place of its market bears them (a locality inside a town
 * or a municipality, the other official language's name, an exonym, a Cyrillic name).
 *
 * Each source writes its own rows only (`source`: `ie-places`, `fi-places`, `geonames`), set-based
 * in one transaction: the names it no longer gives are deleted, the new ones inserted. A places
 * import therefore never removes another source's names, and a place whose import removes it
 * keeps its names (the search reads current places only).
 */
import type { Sql } from "./db";

/** A name of the place of a market with that kind and code. */
export type PlaceNameRow = {
	kind: "region" | "department" | "commune" | "arrondissement";
	code: string;
	name: string;
	/** ISO 639 language of the name, when the source gives one. */
	lang: string | null;
};

export type PlaceNamesStats = {
	/** Rows given whose place the market does not have (dropped). */
	unknownPlaces: number;
	inserted: number;
	updated: number;
	removed: number;
	/** Names of the source in the market after the write. */
	total: number;
};

/**
 * Replaces the names a source gives the places of a market: one spelling of each name in Latin
 * (or Greek) letters and one in Cyrillic ones (`Narva`, `Нарва`), the first the source gives. A
 * name whose key is empty (a script `directory.place_name_key` does not read) or that the place's
 * own name already matches is not stored. Throws, and writes nothing, when the source gives no
 * name at all while the market has some of it: an empty download must not wipe them.
 */
export async function writePlaceNames(
	sql: Sql,
	country: string,
	source: string,
	rows: readonly PlaceNameRow[],
): Promise<PlaceNamesStats> {
	return sql.begin(async (tx) => {
		const [existing] = await tx<{ n: number }[]>`
			SELECT count(*)::integer AS n FROM directory.place_names
			WHERE country = ${country} AND source = ${source}
		`;
		if (rows.length === 0 && (existing?.n ?? 0) > 0) {
			throw new Error(`${source}: no place name for ${country}, ${existing?.n} stored: kept`);
		}
		await tx`
			CREATE TEMP TABLE import_place_names ON COMMIT DROP AS
			-- One spelling per key and script: "Södermalm", not also "Sodermalm"; "Narva" (or
			-- "Νάρβα", which reads the same) and "Нарва", which the suggestions print as typed.
			SELECT DISTINCT ON (p.id, directory.place_name_key(r.name), directory.text_norm(r.name) = '')
				p.id AS place_id, btrim(r.name) AS name, r.lang
			FROM ROWS FROM (jsonb_to_recordset(${JSON.stringify(rows)}::text::jsonb)
				AS (kind text, code text, name text, lang text)) WITH ORDINALITY
				AS r (kind, code, name, lang, ord)
			JOIN directory.places p ON p.country = ${country} AND p.kind = r.kind AND p.code = r.code
			WHERE directory.place_name_key(r.name) <> ''
				-- The place's own name is found as it is (text_norm, 0037); its Cyrillic spelling is not.
				AND directory.text_norm(r.name) <> directory.text_norm(p.name)
			-- The first spelling a source gives (a locality's own name before its other ones).
			ORDER BY p.id, directory.place_name_key(r.name), directory.text_norm(r.name) = '', r.ord
		`;
		const [known] = await tx<{ n: number }[]>`
			SELECT count(*)::integer AS n
			FROM jsonb_to_recordset(${JSON.stringify(rows.map(({ kind, code }) => ({ kind, code })))}::text::jsonb)
				AS r (kind text, code text)
			WHERE NOT EXISTS (
				SELECT 1 FROM directory.places p
				WHERE p.country = ${country} AND p.kind = r.kind AND p.code = r.code)
		`;
		const removed = await tx`
			DELETE FROM directory.place_names n
			WHERE n.country = ${country} AND n.source = ${source}
				AND NOT EXISTS (
					SELECT 1 FROM import_place_names r
					WHERE r.place_id = n.place_id AND r.name = n.name)
		`;
		const written = await tx<{ inserted: boolean }[]>`
			INSERT INTO directory.place_names AS n (place_id, country, name, source, lang)
			SELECT r.place_id, ${country}, r.name, ${source}, r.lang FROM import_place_names r
			ON CONFLICT (place_id, source, name) DO UPDATE SET lang = excluded.lang
			WHERE n.lang IS DISTINCT FROM excluded.lang
			RETURNING (xmax = 0) AS inserted
		`;
		const [total] = await tx<{ n: number }[]>`
			SELECT count(*)::integer AS n FROM directory.place_names
			WHERE country = ${country} AND source = ${source}
		`;
		return {
			unknownPlaces: known?.n ?? 0,
			inserted: written.filter((row) => row.inserted).length,
			updated: written.filter((row) => !row.inserted).length,
			removed: removed.count,
			total: total?.n ?? 0,
		};
	});
}
