"use client";

import { useTranslations } from "next-intl";
import { errorCode } from "../agenda/agenda-shared";

/** The refusals a person can do something about; any other failure gets the generic sentence. */
const KNOWN_ERRORS = [
	"SLUG_TAKEN",
	"SLUG_LOCKED",
	"NO_PLACES",
	"TOO_MANY_PLACES",
	"UNKNOWN_PLACES",
	"UNKNOWN_ACCOUNT",
	"STALE_REVISION",
	"NOTHING_TO_REVIEW",
	"TRANSITION_REFUSED",
	"TOO_MANY_REQUESTS",
	"TOO_LARGE",
	"UNSUPPORTED",
] as const;

/** The sentence of a refusal, with the codes of places it names (`UNKNOWN_PLACES:29999,2A999`). */
export function useTerritoryError() {
	const t = useTranslations("Territories.errors");
	const tCommon = useTranslations("Agenda.common");
	return (error: unknown): string => {
		const [name, codes = ""] = errorCode(error)?.split(":") ?? [];
		const code = KNOWN_ERRORS.find((known) => known === name);
		return code ? t(code, { codes: codes.split(",").join(", ") }) : tCommon("failed");
	};
}

const FIELD_ERRORS = [
	"required",
	"tooLong",
	"markup",
	"slug",
	"codes",
	"website",
	"email",
	"phone",
] as const;

/** What to correct in each field, from a form's own validation (`~/lib/territory-schema`). */
export function useFieldErrors() {
	const t = useTranslations("Territories.errors.field");
	return (error: {
		issues: readonly { path: readonly PropertyKey[]; message: string }[];
	}): Record<string, string> =>
		Object.fromEntries(
			// The first problem of a field is the one to correct first.
			[...error.issues].reverse().map(({ path, message }) => [
				String(path[0] ?? ""),
				// A field cut short by the length of the request says so, like one a little too long.
				t(FIELD_ERRORS.find((known) => known === message) ?? "tooLong"),
			]),
		);
}
