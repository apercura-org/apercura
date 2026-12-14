/**
 * The words people search a pharmacy on duty by, in the markets' languages and the visitors'
 * ("pharmacie de garde", "farmacia di turno", "Notdienstapotheke", "on-duty pharmacy",
 * "εφημερεύον φαρμακείο"). The search aliases of each market send them to its pharmacies' listing
 * (`taxonomy/search-aliases`); in a market with a rota (`DUTY_MARKETS`) the search sends them to
 * its pages of pharmacies on duty instead (`apps/web/src/server/search-redirect.ts`).
 *
 * A query is one of them as a whole, never because it contains one: "pharmacie de garde Lyon"
 * typed in "Qui ?" is not read as a place.
 */

const DUTY_SEARCH_TERMS = [
	// French
	"pharmacie de garde",
	"pharmacies de garde",
	"pharmacie de nuit",
	"pharmacie ouverte",
	// English
	"on-duty pharmacy",
	"on-duty pharmacies",
	"on duty pharmacy",
	"pharmacy on duty",
	"pharmacies on duty",
	"duty pharmacy",
	"duty pharmacies",
	"late-night pharmacy",
	"emergency pharmacy",
	"open pharmacy",
	// German
	"Notdienstapotheke",
	"Notdienstapotheken",
	"Notdienst-Apotheke",
	"Apothekennotdienst",
	"Apotheken-Notdienst",
	"Notapotheke",
	"Apotheke Notdienst",
	// Spanish
	"farmacia de guardia",
	"farmacias de guardia",
	// Italian
	"farmacia di turno",
	"farmacie di turno",
	"farmacia di guardia",
	// Greek
	"εφημερεύον φαρμακείο",
	"εφημερεύοντα φαρμακεία",
	"διημερεύον φαρμακείο",
	"διημερεύοντα φαρμακεία",
	"διανυκτερεύον φαρμακείο",
	"διανυκτερεύοντα φαρμακεία",
] as const;

/**
 * A query as the terms are compared: accents and case dropped, hyphens and punctuation read as
 * spaces, spaces collapsed ("Pharmacie  de GARDE", "pharmacie-de-garde", "Εφημερεύοντα
 * φαρμακεία" match).
 */
export function dutySearchKey(text: string): string {
	return text
		.normalize("NFD")
		.replace(/\p{M}+/gu, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

const KEYS: ReadonlySet<string> = new Set(DUTY_SEARCH_TERMS.map(dutySearchKey));

/** Whether "Qui ?" asks for a pharmacy on duty, as a whole. */
export function isDutySearch(text: string | null | undefined): boolean {
	return Boolean(text) && KEYS.has(dutySearchKey(text ?? ""));
}
