import { buttonClass } from "../controls";

/**
 * The search, as a row of the form: Astryx's text fields at the large size ("Qui ?", "Où ?"),
 * each its label over its box, and the accent button at the end of the row. A short choice (the
 * country searched) is printed under the row from 768 px, so the fields keep its width. Plain
 * strings, shared by the server form (`BookletSearch`) and the one with suggestions.
 *
 * A compact form (`data-compact` on the form, read through `group-data-compact/search`: the
 * search bar over the results) is one row from 768 px: "Qui ?", "Où ?", the country as a small
 * trailing control with "near me" beside it as an icon, then the button, with 48 px fields and
 * small labels. On a phone it stays stacked, tighter. Classes are written out in full for
 * Tailwind to find them.
 */
export const searchClasses = {
	form: "group/search flex flex-col gap-4 data-compact:gap-2 md:flex-row md:flex-wrap md:items-end md:gap-x-3 md:gap-y-4 md:data-compact:flex-nowrap md:data-compact:gap-x-2",
	// From 768 px the cells are items of the form's row itself, beside the button.
	cells: "flex flex-col gap-4 group-data-compact/search:gap-2 md:contents",
	// "Qui ?" takes the wider share of the row: its hint is the longer one.
	cell: "relative flex min-w-0 flex-1 flex-col gap-1.5 text-ink group-data-compact/search:gap-0.5 md:first-of-type:flex-[1.4]",
	label: "font-semibold text-ink group-data-compact/search:text-meta",
	input:
		"input min-h-13 text-ellipsis [&::-webkit-search-cancel-button]:hidden group-data-compact/search:min-h-12",
	submit: `${buttonClass("stamp", "lg")} md:min-w-40 group-data-compact/search:min-h-12 md:group-data-compact/search:min-w-0`,
	choice:
		"flex flex-wrap items-center gap-x-3 gap-y-2 md:order-last md:basis-full md:group-data-compact/search:order-none md:group-data-compact/search:grid md:group-data-compact/search:basis-auto md:group-data-compact/search:grid-cols-[auto_auto] md:group-data-compact/search:items-end md:group-data-compact/search:gap-x-1 md:group-data-compact/search:gap-y-0.5",
	// In the compact row, the country's label spans its select and the "near me" icon.
	choiceLabel: "md:group-data-compact/search:col-span-2",
	choiceBox: "input-box relative inline-flex items-center",
	choiceSelect:
		"min-h-11 cursor-pointer appearance-none rounded-field bg-transparent py-1 ps-3 pe-10 text-body text-ink outline-none [&>option]:bg-paper [&>option]:text-ink md:group-data-compact/search:min-h-[2.8125rem]",
} as const;
