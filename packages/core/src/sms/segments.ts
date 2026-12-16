/**
 * The length of a text message, as operators count it (3GPP TS 23.038 for the alphabets, TS 23.040
 * for the parts): the 7-bit alphabet of GSM holds 160 characters in one part, UCS-2 holds 70. A
 * longer text is cut in parts that each lose a few characters to the header that joins them.
 */

/** GSM 03.38 default alphabet: one unit a character. */
const BASIC = new Set(
	"@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ" +
		"§¿abcdefghijklmnopqrstuvwxyzäöñüà",
);
/** Its extension table: an escape comes before each one, so two units. */
const EXTENDED = new Set("\f^{}\\[~]|€");

/** Characters outside the alphabet that another one stands for without changing what is read. */
const SUBSTITUTES: Readonly<Record<string, string>> = {
	"\u2018": "'",
	"\u2019": "'",
	"\u02bc": "'",
	"\u201c": '"',
	"\u201d": '"',
	"\u201e": '"',
	"\u00ab": '"',
	"\u00bb": '"',
	// Non-breaking hyphen, dashes, bullets.
	"\u2011": "-",
	"\u2013": "-",
	"\u2014": "-",
	"\u00b7": "-",
	"\u2022": "-",
	"\u2026": "...",
	"\u0153": "oe",
	"\u0152": "OE",
	// Non-breaking and thin spaces.
	"\u00a0": " ",
	"\u2009": " ",
	"\u202f": " ",
};

const inAlphabet = (character: string) => BASIC.has(character) || EXTENDED.has(character);

/**
 * The same text in the GSM alphabet as far as it goes: typographic signs become plain ones, and a
 * letter the alphabet lacks loses its accent ("Hôpital" → "Hopital", but "santé" stays). What has
 * no equivalent is kept, and the message is then sent in UCS-2.
 */
export function toGsm7(text: string): string {
	let out = "";
	for (const character of text.normalize("NFC")) {
		if (inAlphabet(character)) {
			out += character;
			continue;
		}
		const substitute = SUBSTITUTES[character];
		if (substitute !== undefined) {
			out += substitute;
			continue;
		}
		const plain = character.normalize("NFD").replace(/\p{M}/gu, "");
		out += plain !== "" && [...plain].every(inAlphabet) ? plain : character;
	}
	return out;
}

export interface SmsLength {
	encoding: "gsm7" | "ucs2";
	/** Septets, or UTF-16 code units. */
	units: number;
	/** Parts the operator sends and bills; 0 for an empty text. */
	segments: number;
}

/**
 * Counts the parts of a message. A character never sits across two parts: neither an extended one
 * with its escape, nor a surrogate pair.
 */
export function smsLength(text: string): SmsLength {
	const characters = [...text];
	const gsm = characters.every(inAlphabet);
	const widths = characters.map((character) =>
		gsm ? (EXTENDED.has(character) ? 2 : 1) : character.length,
	);
	const units = widths.reduce((total, width) => total + width, 0);
	const [alone, joined] = gsm ? [160, 153] : [70, 67];
	const encoding = gsm ? "gsm7" : "ucs2";
	if (units <= alone) {
		return { encoding, units, segments: units === 0 ? 0 : 1 };
	}
	let segments = 1;
	let used = 0;
	for (const width of widths) {
		if (used + width > joined) {
			segments += 1;
			used = 0;
		}
		used += width;
	}
	return { encoding, units, segments };
}
