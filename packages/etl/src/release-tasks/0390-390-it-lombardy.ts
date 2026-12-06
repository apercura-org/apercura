import type { ReleaseTask } from "../release-tasks";

// #390: retry Italy's accessible lists, including Lombardy's full CSV on its
// alternate publisher host if needed. Piemonte's two unavailable sources are
// unselected; their existing records remain untouched. Restricted-role
// baseline and identical-snapshot dry run: 29,655 pages, zero changed or
// unpublished. The normal breakers remain in force; no approval bound.
export default {
	id: "390-it-lombardy",
	command: "etl:it",
	args: [
		"--force",
		"--sources=farmacie,parafarmacie,posti-letto,bolzano,trento,lombardia-ricoveri,toscana-farmacie,calabria",
	],
	reason:
		"#390: retry Lombardy's byte-identical official CSV with the other available Italian lists",
	markets: ["IT"],
} satisfies ReleaseTask;
