import type { ReleaseTask } from "../release-tasks";

// #331: Italy's regional lists, read beside the ministry's three: Piemonte's public structures
// and private residences, Bolzano's health layers, Trento's structures and Calabria's accredited
// private facilities give places of their own (outpatient clinics, labs, nursing homes, consultori,
// mental health centres, addiction services, guardia medica, rehabilitation centres, hospices);
// Lombardy, Tuscany, Bolzano, Trento and Calabria give the ministry's places phones and points on
// a strict match. Dry run of 2 December 2026 on the ten live lists, over an import of the
// ministry's three lists of the same day: 2,199 new pages, all indexable (the breaker does not
// count additions), 1,545 new listing pages; 840 of 28,986 pages change (2.90%: the phones and
// points the regional lists give, and the lists credited on them), none unpublished; 30,942 of
// 31,185 sites placed in their municipality (99.22%). All under the breakers (10% modified, 1%
// unpublished, 99% placed): no approval, as a bound under a breaker's own threshold could never
// apply. --force because the ministry's unchanged lists would skip the run.
export default {
	id: "331-it-reimport",
	command: "etl:it",
	args: ["--force"],
	reason:
		"#331: Italy's regional lists (Piemonte, Bolzano, Trento, Calabria places; Lombardy, Tuscany phones): 2,199 new pages, 840 of 28,986 changed (2.90%), none unpublished",
	markets: ["IT"],
} satisfies ReleaseTask;
