import type { ReleaseTask } from "../release-tasks";

// #347: GeoNames' other names of the Austrian Gemeinden: the former Gemeinden merged into another
// (Oberzeiring and Möderbrugg in Pölstal), localities and exonyms. Run on 3 December 2026 against
// GeoNames' live AT extract, over Statistik Austria's 2,092 Gemeinden and Vienna's 23 districts:
// 3,078 localities read, 3,055 placed, 3,676 names written (0 before); 2 s, 0.18 GB peak RSS.
export default {
	id: "347-at-place-names",
	command: "etl:place-names",
	args: ["--country", "at"],
	reason:
		"#347: GeoNames' other names of the Austrian Gemeinden (Oberzeiring in Pölstal): 3,676 names on 3,055 localities",
	markets: ["AT"],
} satisfies ReleaseTask;
