export type RequestedRange = { start: number; end: number } | "unsatisfiable" | null;

/**
 * The part of a file a `Range` header asks for (RFC 9110, 14.2), both ends included: what resumes
 * an interrupted download. Null for the whole file, which is also the answer to a header of
 * several ranges or of another form, as the RFC allows.
 */
export function requestedRange(header: string | null, size: number): RequestedRange {
	const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
	if (!match) return null;
	const [, first = "", last = ""] = match;
	if (first === "" && last === "") return null;
	if (first === "") {
		const length = Math.min(Number(last), size);
		return length === 0 ? "unsatisfiable" : { start: size - length, end: size - 1 };
	}
	const start = Number(first);
	const end = last === "" ? size - 1 : Math.min(Number(last), size - 1);
	if (last !== "" && Number(last) < start) return null;
	return start >= size ? "unsatisfiable" : { start, end };
}
