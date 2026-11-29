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
 * small labels. On a phone it stays stacked, tighter.
 *
 * A hero form (`data-hero`, read through `group-data-hero/search`: the homes' hero band) is one
 * joined bar on its white surface, raised on Astryx's medium elevation: "Qui ?" | "Où ?" |
 * "Chercher", each field a 56 px segment with its leading icon and its label set small inside
 * it, the whole segment the field's target. The bar is the form's `::before`, a grid item under
 * the fields' row, and its dark-mode edge the form's `::after`, over them; the fields and their
 * labels also lay the bar's white under their own text, so its contrast is measurable; the country and "near me" sit under it on the band, quiet, in its white type.
 * On a phone the segments and the button stack inside the bar. Every item is placed on the
 * grid, so the DOM (and the reading and focus order) stays the plain form's.
 *
 * Classes are written out in full for Tailwind to find them.
 */
export const searchClasses = {
	form: [
		"group/search flex flex-col gap-4 data-compact:gap-2 md:flex-row md:flex-wrap md:items-end md:gap-x-3 md:gap-y-4 md:data-compact:flex-nowrap md:data-compact:gap-x-2",
		// The hero bar: a grid, its white surface drawn by `::before` under the fields' row.
		"data-hero:grid data-hero:grid-cols-1 data-hero:gap-0 md:data-hero:grid-cols-(--search-cols) not-data-single:[--search-cols:minmax(0,1.35fr)_minmax(0,1fr)_auto] data-single:[--search-cols:minmax(0,1fr)_auto] md:data-hero:items-stretch md:data-hero:gap-x-0 md:data-hero:gap-y-0",
		"data-hero:[--focus-ring:var(--color-accent)]",
		"data-hero:before:col-span-full data-hero:before:col-start-1 data-hero:before:row-[1/4] data-hero:before:rounded-panel data-hero:before:bg-hero-bar data-hero:before:shadow-raised data-hero:before:content-[''] md:data-hero:before:row-[1/2]",
		// Its edge (dark only) is `::after`, over the fields, so their own white ground never hides it.
		"data-hero:after:pointer-events-none data-hero:after:z-2 data-hero:after:col-span-full data-hero:after:col-start-1 data-hero:after:row-[1/4] data-hero:after:rounded-panel data-hero:after:border data-hero:after:border-hero-bar-edge data-hero:after:content-[''] md:data-hero:after:row-[1/2]",
	].join(" "),
	// From 768 px the cells are items of the form's row itself, beside the button.
	cells:
		"flex flex-col gap-4 group-data-compact/search:gap-2 group-data-hero/search:contents md:contents",
	// "Qui ?" takes the wider share of the row: its hint is the longer one.
	cell: [
		"relative flex min-w-0 flex-1 flex-col gap-1.5 text-ink group-data-compact/search:gap-0.5 md:first-of-type:flex-[1.4]",
		// Hero: "Qui ?" first, "Où ?" under it on a phone and beside it from 768 px, a rule between.
		"group-data-hero/search:col-start-1 group-data-hero/search:row-start-1 group-data-hero/search:gap-0",
		"group-data-hero/search:nth-2:row-start-2 group-data-hero/search:nth-2:border-t group-data-hero/search:nth-2:border-rule-soft md:group-data-hero/search:nth-2:col-start-2 md:group-data-hero/search:nth-2:row-start-1 md:group-data-hero/search:nth-2:border-t-0 md:group-data-hero/search:nth-2:border-s",
	].join(" "),
	label: [
		"font-semibold text-ink group-data-compact/search:text-meta",
		// Hero: set small inside the segment, over the field's text; a press goes to the field.
		"group-data-hero/search:pointer-events-none group-data-hero/search:absolute group-data-hero/search:start-12 group-data-hero/search:top-1.5 group-data-hero/search:z-1 group-data-hero/search:bg-hero-bar group-data-hero/search:text-folio",
	].join(" "),
	// The field's leading icon: the hero's only.
	icon: "pointer-events-none absolute start-4 top-1/2 z-1 hidden size-6 -translate-y-1/2 text-ink-muted group-data-hero/search:block group-data-hero/search:text-hero-bar-muted",
	input: [
		"input min-h-13 text-ellipsis [&::-webkit-search-cancel-button]:hidden group-data-compact/search:min-h-12",
		// Hero: the whole segment, borderless on the bar, the ring drawn inside it.
		"group-data-hero/search:min-h-14 group-data-hero/search:rounded-panel group-data-hero/search:border-0 group-data-hero/search:bg-hero-bar group-data-hero/search:placeholder:text-hero-bar-muted group-data-hero/search:pt-6 group-data-hero/search:pe-4 group-data-hero/search:pb-1.5 group-data-hero/search:ps-12 group-data-hero/search:leading-6 group-data-hero/search:shadow-none group-data-hero/search:focus-visible:-outline-offset-3",
	].join(" "),
	submit: [
		`${buttonClass("stamp", "lg")} md:min-w-40 group-data-compact/search:min-h-12 md:group-data-compact/search:min-w-0`,
		// Hero: inside the bar, at the end of the row (under the fields on a phone).
		"group-data-hero/search:col-start-1 group-data-hero/search:row-start-3 group-data-hero/search:m-2 group-data-hero/search:mt-0 md:group-data-hero/search:col-[-2/-1] md:group-data-hero/search:row-start-1 md:group-data-hero/search:m-1.5 md:group-data-hero/search:min-h-11 md:group-data-hero/search:min-w-0 md:group-data-hero/search:px-5 lg:group-data-hero/search:min-w-36 lg:group-data-hero/search:px-6",
	].join(" "),
	choice: [
		"flex flex-wrap items-center gap-x-3 gap-y-2 md:order-last md:basis-full md:group-data-compact/search:order-none md:group-data-compact/search:grid md:group-data-compact/search:basis-auto md:group-data-compact/search:grid-cols-[auto_auto] md:group-data-compact/search:items-end md:group-data-compact/search:gap-x-1 md:group-data-compact/search:gap-y-0.5",
		// Hero: under the bar, on the band.
		"group-data-hero/search:col-span-full group-data-hero/search:col-start-1 group-data-hero/search:row-start-4 group-data-hero/search:mt-4 group-data-hero/search:[--focus-ring:var(--color-on-dark)] md:group-data-hero/search:row-start-2",
	].join(" "),
	// In the compact row, the country's label spans its select and the "near me" icon.
	choiceLabel:
		"font-semibold text-ink group-data-compact/search:text-meta md:group-data-compact/search:col-span-2 group-data-hero/search:font-medium group-data-hero/search:text-on-hero group-data-hero/search:text-meta",
	choiceBox:
		"input-box relative inline-flex items-center group-data-hero/search:border-on-hero-muted group-data-hero/search:bg-transparent group-data-hero/search:shadow-none",
	choiceSelect: [
		"min-h-11 cursor-pointer appearance-none rounded-field bg-transparent py-1 ps-3 pe-10 text-body text-ink outline-none [&>option]:bg-paper [&>option]:text-ink md:group-data-compact/search:min-h-[2.8125rem]",
		"group-data-hero/search:text-on-hero group-data-hero/search:text-meta",
	].join(" "),
	choiceChevron:
		"pointer-events-none absolute end-3 size-5 text-ink-muted group-data-hero/search:text-on-hero-muted",
	// Where "near me" renders: on the band, its quiet button takes the band's white type.
	choiceSlot: "contents group-data-hero/search:[--color-text-primary:var(--color-on-dark)]",
} as const;
