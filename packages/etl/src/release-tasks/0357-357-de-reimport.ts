import type { ReleaseTask } from "../release-tasks";

// #357: German hospital sites filed by their departments: a psychiatric hospital with its
// neurology (`Asklepios Fachklinikum Teupitz`: 2800, 2900) is a psychiatric clinic, a site its
// name calls a children's hospital, with a children's department and no adults' one (`AKK Altonaer
// Kinderkrankenhaus`), a children's clinic. Reproduced on 3 December 2026 against the live lists:
// imported with the code of main (e44fa939), then `etl:de --force` with this fix as
// `apercura_etl`: 41 of 8,834 pages re-kinded (35 psychiatric, 6 children's), none unpublished.
// Under the breakers: no approval. `--force` because unchanged lists would skip the run.
export default {
	id: "357-de-reimport",
	command: "etl:de",
	args: ["--force"],
	reason:
		"#357: German psychiatric hospitals with neurology and children's hospitals by name: 41 of 8,834 pages re-kinded, none unpublished",
	markets: ["DE"],
} satisfies ReleaseTask;
