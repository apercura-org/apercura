import "server-only";
import { isLocumProfession } from "@apercura/core/locum";
import { locumEnabled } from "./config";

/** What the pages need to know of a practice before they show anything about replacements. */
interface Practice {
	country: string;
	professionCode: string | null;
	isOwner: boolean;
}

/**
 * The person's practice the replacement pages are about, their own before one they help run, or
 * undefined: the feature is off, or no practice of theirs is in France and one of the five
 * professions. Navigation and the choice of a page only: every procedure checks again.
 */
export function locumPractice<P extends Practice>(practices: readonly P[]): P | undefined {
	return locumEnabled() ? concernedPractice(practices) : undefined;
}

/** The same choice whatever is switched on: the openings (`server/openings`) are for them too. */
export function concernedPractice<P extends Practice>(practices: readonly P[]): P | undefined {
	const concerned = practices.filter(
		({ country, professionCode }) =>
			country === "FR" && professionCode !== null && isLocumProfession(professionCode),
	);
	return concerned.find((practice) => practice.isOwner) ?? concerned[0];
}
