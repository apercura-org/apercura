import { expect, type Locator } from "@playwright/test";

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Expects `field` to be invalid with `message` as its error: named in the field's own
 * description (`aria-describedby`), so a screen reader reads it with the field, and printed in
 * the element that description points at. Not a page-wide `getByText`: Astryx also speaks the
 * message through its persistent live region (`[data-astryx-live-region]`, or
 * `[data-astryx-modal-live-region]` inside a dialog), which holds the same text.
 */
export async function expectFieldError(field: Locator, message: string) {
	await expect(field).toHaveAttribute("aria-invalid", "true");
	await expect(field).toHaveAccessibleDescription(new RegExp(escapeRegExp(message)));
	const ids = ((await field.getAttribute("aria-describedby")) ?? "").split(/\s+/).filter(Boolean);
	const described = field.page().locator(ids.map((id) => `[id="${id}"]`).join(", "));
	await expect(described.filter({ hasText: message })).toBeVisible();
}
