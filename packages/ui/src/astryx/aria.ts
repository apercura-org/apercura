import { type ReactNode, type RefObject, useLayoutEffect } from "react";
import { textOf } from "./text";

/**
 * Says on the control itself that it is invalid and, when given, what describes it. Every field
 * marks its control `aria-invalid` this way (whatever Astryx does); only the fields that print
 * their own hint and error (the combo box, the code field) pass `describedBy`.
 */
export function useControlDescription(
	control: RefObject<HTMLElement | null>,
	isInvalid: boolean,
	/** `undefined` leaves the control's own `aria-describedby`. */
	describedBy?: string | null,
) {
	useLayoutEffect(() => {
		const element = control.current;
		if (!element) return;
		if (isInvalid) element.setAttribute("aria-invalid", "true");
		else element.removeAttribute("aria-invalid");
		if (describedBy) element.setAttribute("aria-describedby", describedBy);
		else if (describedBy === null) element.removeAttribute("aria-describedby");
	});
}

/** Ids for a field's hint and error, and the `aria-describedby` that names them, in that order. */
export function describedBy(...ids: (string | false | null | undefined)[]) {
	const list = ids.filter(Boolean).join(" ");
	return list === "" ? undefined : list;
}

/**
 * A field's error as Astryx's status: Astryx draws the red edge and its icon, prints the message
 * under the box and names it in the control's `aria-describedby`.
 */
export function errorStatus(error: string | null) {
	return error !== null ? { type: "error" as const, message: error } : undefined;
}

/** A field's hint as Astryx's `description`: plain text, which Astryx prints with the label. */
export function hintOf(description: ReactNode) {
	return description != null ? textOf(description) : undefined;
}
