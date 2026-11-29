"use client";

import { useLayoutEffect } from "react";

/**
 * Astryx keeps a polite live region (`role="status"`) inside every button, for the word it says
 * while the button is pending. An empty one in each of a page's buttons is noise: one more
 * status to a screen reader's list of regions, inside a button, whose content is
 * presentational. Here it is a plain polite live region, and only while the button is pending,
 * the only time it speaks; Astryx writes the word a render after, once the region is in place.
 * Used by every button built on Astryx's (`Button`, `ActionButton`), as a link or not.
 */
export function usePendingRegion(button: { current: HTMLElement | null }, isPending: boolean) {
	useLayoutEffect(() => {
		const region = button.current?.querySelector<HTMLElement>(
			':scope > [role="status"], :scope > [data-pending-region]',
		);
		if (!region) return;
		region.setAttribute("data-pending-region", "");
		region.removeAttribute("role");
		if (isPending) region.setAttribute("aria-live", "polite");
		else region.removeAttribute("aria-live");
	}, [button, isPending]);
}
