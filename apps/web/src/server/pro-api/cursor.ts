import { z } from "zod";
import { ApiProblem } from "./problem";

/*
 * The cursor of a list: the sort key of its last row, opaque to the customer. It is not signed:
 * it opens nothing, every filter is applied again to the page it starts.
 */

/** What an `integer` of the database holds: a cursor made by hand is refused, never an error there. */
const whole = z.number().int().min(0).max(2_147_483_647);
const cursorShape = z.union([z.tuple([whole]), z.tuple([whole, whole])]);

/** `[id]`, or `[distance, id]` for a list sorted by distance. */
export type Cursor = z.infer<typeof cursorShape>;

export function encodeCursor(cursor: Cursor): string {
	return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

/** The cursor a customer sends back, of the `length` the list sorts by. */
export function decodeCursor(value: string | undefined, length: 1 | 2): Cursor | null {
	if (value === undefined) return null;
	try {
		const cursor = cursorShape.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
		if (cursor.length === length) return cursor;
	} catch {
		// Not one of ours: answered below.
	}
	throw new ApiProblem(
		400,
		"INVALID_CURSOR",
		"This cursor belongs to another list. Send the next_cursor of the previous page, with the same filters.",
	);
}
