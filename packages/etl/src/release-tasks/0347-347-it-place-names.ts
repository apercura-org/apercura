import type { ReleaseTask } from "../release-tasks";

// #347: GeoNames' other names of the Italian comuni: their frazioni and main localities named
// otherwise (Lampedusa in Lampedusa e Linosa, Fregene in Fiumicino) and South Tyrol's German
// names (Bozen). Run on 3 December 2026 against GeoNames' live IT extract, over ISTAT's 7,896
// comuni: 11,923 localities read, 11,921 placed, 9,010 names written (0 before); 3 s, 0.32 GB
// peak RSS.
export default {
	id: "347-it-place-names",
	command: "etl:place-names",
	args: ["--country", "it"],
	reason:
		"#347: GeoNames' other names of the Italian comuni (Lampedusa in Lampedusa e Linosa): 9,010 names on 11,921 localities",
	markets: ["IT"],
} satisfies ReleaseTask;
