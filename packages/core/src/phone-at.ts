/**
 * Austrian phone numbers (`+43`): normalization to E.164 and display in the
 * national form. Pure functions, no I/O.
 */

/**
 * The Austrian numbering plan as RTR publishes it (open data `tn-ortsnetze` and `tn-dienste`).
 * Of its 1,022 area codes ("Ortsnetzkennzahlen"), Vienna's has one digit (1); Graz's,
 * Klagenfurt's, Innsbruck's, Salzburg's and Linz's have three (316, 463, 512, 662, 732); the
 * 1,016 others have four (2622 Wiener Neustadt, 6542 Zell am See). Then the private networks'
 * 5 (`05 0100`, always followed by a 0) and the three digits of the mobile networks (650 to 699,
 * except 654, 656 and 658, which begin the Pinzgau's and Pongau's landlines, and Salzburg's 662).
 * Last, the three digits of the location-independent and service numbers.
 */
const THREE_DIGIT: ReadonlySet<string> = new Set([
	// Graz, Klagenfurt, Innsbruck, Salzburg, Linz.
	"316",
	"463",
	"512",
	"662",
	"732",
	// The mobile networks.
	..."650 651 652 653 655 657 659 660 661 663 664 665 666 667 668 669".split(" "),
	...Array.from({ length: 30 }, (_, index) => String(670 + index)),
	// Location-independent, convergent, dial-up, tariff-free and premium-rate services.
	..."718 720 780 800 804 810 820 821 828 900 901 930 931".split(" "),
]);

/** The length of the area code or range of a national number (without its leading 0). */
function areaCodeLength(national: string): number {
	if (national.startsWith("1") || national.startsWith("50")) return 1;
	if (THREE_DIGIT.has(national.slice(0, 3))) return 3;
	return 4;
}

/**
 * Converts an Austrian number as published (`01 7673315`, `+43 1 7673315`,
 * `0043 664 1234567`, `0677 62795797`) to E.164 (`+4317673315`). A number
 * without its leading 0 (`7673315`) takes `localAreaCode`, the area code of
 * the source when it only lists numbers of one city (Vienna: `1`), and is
 * refused without one. Returns null when the value is not a plausible
 * Austrian number: 4 to 13 digits after `+43`, never starting with 0.
 */
export function toE164At(
	raw: string | null | undefined,
	options: { localAreaCode?: string } = {},
): string | null {
	if (!raw) return null;
	let digits = raw.replace(/\(0\)/g, "").replace(/[^\d+]/g, "");
	if (digits.startsWith("+")) {
		if (!digits.startsWith("+43")) return /^\+\d{8,15}$/.test(digits) ? digits : null;
		digits = digits.slice(3);
	} else if (digits.startsWith("0043")) {
		digits = digits.slice(4);
	} else if (digits.startsWith("0")) {
		digits = digits.slice(1);
	} else if (options.localAreaCode) {
		digits = `${options.localAreaCode}${digits}`;
	} else {
		return null;
	}
	return /^[1-9]\d{3,12}$/.test(digits) ? `+43${digits}` : null;
}

/**
 * Prints an Austrian E.164 number the way it is written in Austria (ÖNORM A 1080): the area
 * code with its leading 0, a space, the subscriber number (`+4317673315` -> `01 7673315`,
 * `+436641458428` -> `0664 1458428`, `+43316123456` -> `0316 123456`, `+4365422345` ->
 * `06542 2345`). An extension stays joined to the subscriber number (`01 360668000`): the
 * stored number does not tell where it begins. Other countries' numbers are returned unchanged.
 */
export function formatPhoneAt(e164: string): string {
	if (!e164.startsWith("+43")) return e164;
	const national = e164.slice(3);
	if (!/^\d+$/.test(national)) return e164;
	const length = areaCodeLength(national);
	if (national.length <= length) return `0${national}`;
	return `0${national.slice(0, length)} ${national.slice(length)}`;
}
