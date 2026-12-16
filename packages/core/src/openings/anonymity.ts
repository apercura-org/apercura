import { nameMatchKey } from "../normalize";

/*
 * An opening published without its practitioner's name. The app leaves out everything it knows of
 * them; these checks keep the practice's own words from giving it away by accident.
 */

/** Parts of a compound family name that are ordinary words on their own. */
const PARTICLES = new Set(["DE", "DES", "DU", "DI", "DA", "LE", "LA", "LES", "VAN", "VON", "DEN"]);

/**
 * Whether a text holds the practitioner's first or family name, or a part of a compound family
 * name, whatever its case, accents and hyphens. A family name that is also an ordinary word
 * ("Petit") is refused too: the form says why, and the sentence can be put another way.
 */
export function namesPractitioner(
	text: string,
	person: { firstName: string; lastName: string },
): boolean {
	const words = ` ${nameMatchKey(text)} `;
	const family = nameMatchKey(person.lastName);
	const parts = family.split(" ").filter((part) => part.length > 2 && !PARTICLES.has(part));
	return [nameMatchKey(person.firstName), family, ...parts].some(
		(name) => name !== "" && words.includes(` ${name} `),
	);
}

const CONTACTS = [
	/[^\s@]@[^\s@]/u,
	/https?:\/\/|www\./iu,
	/[a-z\d-]\.(?:fr|com|net|org|eu|info|health|doctor)(?![\p{L}\d])/iu,
	// A phone number, with the country's code or the trunk zero.
	/(?<!\d)(?:\+\d{2,3}|00\d{2,3}|0)[ .-]?[1-9](?:[ .-]?\d{2}){4}(?!\d)/u,
];

/** Whether a text holds an e-mail address, a link or a phone number: each leads to the person. */
export function holdsContact(text: string): boolean {
	return CONTACTS.some((pattern) => pattern.test(text));
}
