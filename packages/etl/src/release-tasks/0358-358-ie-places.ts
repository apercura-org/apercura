import type { ReleaseTask } from "../release-tasks";

// #358: Ireland's towns the census names in Irish, named in English on the English pages by the
// gazetteer's English name of the point inside them (`Béal An Mhuirthead` → Belmullet, `An
// Clochán Liath` → Dunglow), their Irish name kept as another name the search finds. Measured on
// 3 December 2026 against the live boundaries and gazetteer, as `apercura_etl`: 25 of 867 towns
// renamed, each keeping its old slug as an alias (its old URLs redirect). `358-ie-reimport` then
// writes the names onto the pages.
export default {
	id: "358-ie-places",
	command: "etl:places",
	args: ["--country", "ie"],
	reason:
		"#358: Irish Gaeltacht towns under their English names on the English pages (25 of 867 towns renamed)",
	markets: ["IE"],
} satisfies ReleaseTask;
