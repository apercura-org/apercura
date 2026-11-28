import { buttonClass } from "../controls";

/**
 * The search, as a row of the form: Astryx's text fields at the large size ("Qui ?", "Où ?"),
 * each its label over its box, and the accent button at the end of the row. A short choice (the
 * country searched) is printed under the row from 768 px, so the fields keep its width. Plain
 * strings, shared by the server form (`BookletSearch`) and the one with suggestions.
 */
export const searchClasses = {
	form: "flex flex-col gap-4 md:flex-row md:flex-wrap md:items-end md:gap-x-3 md:gap-y-4",
	// From 768 px the cells are items of the form's row itself, beside the button.
	cells: "flex flex-col gap-4 md:contents",
	// "Qui ?" takes the wider share of the row: its hint is the longer one.
	cell: "relative flex min-w-0 flex-1 flex-col gap-1.5 text-ink md:first-of-type:flex-[1.4]",
	label: "font-semibold text-ink",
	input: "input min-h-13 text-ellipsis [&::-webkit-search-cancel-button]:hidden",
	submit: `${buttonClass("stamp", "lg")} md:min-w-40`,
	choice: "flex flex-wrap items-center gap-x-3 gap-y-2 md:order-last md:basis-full",
	choiceBox: "input-box relative inline-flex items-center",
	choiceSelect:
		"min-h-11 cursor-pointer appearance-none rounded-field bg-transparent py-1 ps-3 pe-10 text-body text-ink outline-none [&>option]:bg-paper [&>option]:text-ink",
} as const;
