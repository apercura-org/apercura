import type { Page } from "@playwright/test";

/**
 * A text field of the page's search ("Qui ?" is `quoi`, "Où ?" is `ou`), whichever form prints
 * it: the plain GET form (a search box) until the visitor reaches it, then the one with
 * suggestions (a combo box), on the home, the results page and the 404 alike. Found by its
 * name, never by its label: the combo box's list of suggestions carries the field's label too,
 * as the pattern names it, so a lookup by label finds two elements once the form hydrates, and
 * the box it found may be replaced while the test types (#359).
 */
export const searchField = (page: Page, name: "quoi" | "ou") =>
	page.locator(`main search input[name="${name}"]`);
