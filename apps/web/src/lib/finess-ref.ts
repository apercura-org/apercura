import { parseEstablishmentSegment } from "@apercura/core";

/**
 * The FINESS number a person types or pastes for an establishment: the number itself, with or
 * without spaces, or the address of its page, which ends with it. Null for anything else.
 */
export function parseFinessRef(value: string | null): string | null {
	const address = (value ?? "")
		.trim()
		.toLowerCase()
		.replace(/[?#].*$/, "");
	const segment = address.slice(address.lastIndexOf("/") + 1).replace(/\s+/g, "");
	return parseEstablishmentSegment(segment)?.finess ?? null;
}
