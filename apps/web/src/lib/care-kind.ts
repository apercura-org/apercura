/**
 * The kind of care a listing is, read from its slug, for the icon of its tile on the home
 * (`HomeDirectory`). Slugs are each market's own words (`medecin-generaliste`, `zahnaerzte`,
 * `apteegid`…), so the kinds are recognised by the stems those words share. A kind nobody
 * recognises takes the generic cross: the icon is decorative, the label names the listing.
 */
export type CareKind =
	| "doctor"
	| "dentist"
	| "midwife"
	| "nurse"
	| "mind"
	| "eye"
	| "heart"
	| "child"
	| "pharmacy"
	| "facility"
	| "other";

/** First match wins: the specific kinds before the broad ones ("zubni-lekar" is a dentist). */
const KINDS: readonly (readonly [CareKind, RegExp])[] = [
	[
		"pharmacy",
		/pharmacie|pharmacies|pharmacy|pharmacien|apote|apothek|aptee|aptiek|lekarn|farmac|farmak|preparateur/,
	],
	["dentist", /dent|zahn|zubn|stomato|odonto|hambar|hammas|tannkl|zobozdrav|orthodont|ortodont/],
	["midwife", /sage-femme|matron|hebamme|geburtshaus|porodni|ammaemand|midwi/],
	["eye", /ophtalm|oftalm|augen|ocni|okulist|optic|optom|orthopt|ocular/],
	["heart", /cardio|kardio|herz/],
	["child", /pediat|kinderheil|kinderklin|kinderchir|detsky-lekar|otroski|puericul|neuvola/],
	["mind", /psych|psiq|psih|psuh|mielenterv|psykisk|neuro|uzalez|salute-mentale|^serd$/],
	// Care homes before nurses: a "nursing home" is a place.
	[
		"facility",
		/nursing-home|care-home|urgent-care|sykehjem|pflegeheim|case-di-cura|^rsa$|poliambulator|consultori|riabilitazione|opieka|zaklady|hospi|hopit|krankenh|klinik|clinic|spital|szpital|sykehus|nosokom|ligonin|haigla|sairaal|slimnic|ospedal|sanator|policlin|reha|labor|diagnost/,
	],
	["nurse", /infirm|enfermer|pielegniar|nurs|domaci-pece|oendus|slauga|pflege/],
	[
		"doctor",
		/medecin|medicina-general|guardia-medica|huisarts|allgemeinmed|prakticky|druzinski|gp-practices|wijkgezondheid|maisons-medicales|seimos-medicina|perearsti|gimenes-arstu|legekontor|legespes|legevakt|przychodnie-poz|terveysasem|vardcentral|health-centres|centros-de-salud|consultas-medicas|aerzte|lekar|zdravnik|interni|innere/,
	],
];

export function careKind(slug: string): CareKind {
	for (const [kind, pattern] of KINDS) if (pattern.test(slug)) return kind;
	return "other";
}
