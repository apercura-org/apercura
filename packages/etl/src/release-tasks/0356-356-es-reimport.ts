import type { ReleaseTask } from "../release-tasks";

// #356: Spanish names and addresses as Spanish writes them: an article that begins a centre's
// proper name after its kind with a capital (`Hospital Universitario La Paz`), the municipality's
// accents and articles where a name drops them (`Centro de Salud de Cangas de Onís`), a street
// without a number as `s/n`, never `S/N 0`, and no number for the register's zero. Reproduced on
// 3 December 2026 against the live extracts: imported with the code of main (e44fa939), then
// `etl:es --force --geocode-limit 0` with this fix as `apercura_etl`: 7,557 of 114,942 pages
// changed (6.57%: 3,217 names, 4,704 addresses), none unpublished; 9 Madrid pharmacies named by
// an address numbered 0 take the slug of their new name through
// `directory.follow_renamed_slugs` (their old URL redirects). Under the breakers: no approval.
// `--force` because unchanged extracts would skip the run.
export default {
	id: "356-es-reimport",
	command: "etl:es",
	args: ["--force"],
	reason:
		"#356: Spanish articles, municipalities' accents and s/n addresses: 7,557 of 114,942 pages changed (6.57%), none unpublished",
	markets: ["ES"],
} satisfies ReleaseTask;
