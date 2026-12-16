"use client";

import { useCallback, useRef } from "react";

/**
 * Sends the focus to the first field marked invalid, once the errors of a refused submit are
 * drawn: the forms check their own values (`validationBehavior="aria"`).
 */
export function useFocusInvalid() {
	const form = useRef<HTMLDivElement>(null);
	const focusInvalid = useCallback(() => {
		requestAnimationFrame(() => {
			form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]')?.focus();
		});
	}, []);
	return { form, focusInvalid };
}
