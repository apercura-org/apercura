/** Words only, so "Télé-Soins" and "tele soins" read the same; padded to compare whole words. */
const words = (value: string) =>
	` ${value
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim()} `;

/**
 * Whether a practice software, typed by the practice in one free text, names one the locum
 * knows. Both are typed by hand: accents, case and a version number after the name do not count.
 */
export function namesSoftware(practiceSoftware: string | null, known: string): boolean {
	const name = words(known);
	return practiceSoftware !== null && name.trim() !== "" && words(practiceSoftware).includes(name);
}
