/**
 * The page rhythm of the pages Astryx draws natively, on Astryx's 4 px spacing scale (Tailwind's
 * spacing steps are the same 0.25rem): 8 within a group, 16 between related items, 24 to 32
 * between blocks, 48 to 64 between sections. A heading sits closer to its content than a section
 * to the next. One column, one left edge: the page's gutters and nothing else.
 *
 * Read by server components only: imported by a client module too, it stays a module of its own
 * in the error boundary's chunk that every public page loads, instead of being inlined there.
 */
export const rhythm = {
	/** The page's column and its gutters, the one left edge of everything in it. */
	column: "mx-auto w-full max-w-6xl px-5 sm:px-8",
	/** Between the page's sections. */
	sections: "flex flex-col gap-12 lg:gap-16",
	/** Above and below the page's content. */
	page: "py-10 lg:py-14",
	/** A section: its heading, then its content. */
	section: "flex flex-col gap-4",
	/** Between the blocks of a section (places, the facts and their missing line). */
	blocks: "flex flex-col gap-6 md:gap-8",
	/** Within a group (a heading and its line). */
	group: "flex flex-col gap-2",
} as const;

/** A section's heading: the page's one section size. */
export const sectionTitle = "type-title text-ink";

/** A link on a line of its own: a 44 px target. */
export const standaloneLink = "inline-flex min-h-11 items-center";
