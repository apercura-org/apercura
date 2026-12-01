import { ChevronDownIcon } from "@apercura/ui";
import { TextLink } from "~/components/text-link";
import { rhythm, standaloneLink } from "~/lib/rhythm";

/** A link to a page of the directory (a listing, a place, an establishment) and its count. */
export type CountLink = { key: string | number; label: string; href: string; count: number };

const COLUMNS = {
	3: "grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3",
	4: "grid gap-x-8 sm:grid-cols-2 lg:grid-cols-4",
} as const;

/**
 * Plain links in as many columns as fit, each with its count, quiet, after it on its line. No
 * rule between them: the line height spaces them, each line a 44 px target.
 */
export function LinkColumns({
	items,
	count,
	columns = 4,
}: {
	items: readonly CountLink[];
	/** The count of a link, in words (its key tells a listing from a place). */
	count: (value: number, key: string | number) => string;
	columns?: keyof typeof COLUMNS;
}) {
	return (
		<ul className={COLUMNS[columns]}>
			{items.map((item) => (
				// One line of text: the name wraps as words do, the count never splits from its unit.
				<li key={item.key} className="min-h-11 py-2.5 text-body">
					<TextLink href={item.href}>{item.label}</TextLink>{" "}
					<span className="whitespace-nowrap tabular text-meta text-ink-muted">
						{count(item.count, item.key)}
					</span>
				</li>
			))}
		</ul>
	);
}

/**
 * A list of links, the first `shown` on the page and the others behind a disclosure, a
 * `<details>` that works without JavaScript.
 */
export function ShortList({
	items,
	count,
	more,
	shown = 8,
	columns = 4,
}: {
	items: readonly CountLink[];
	/** The count of a link, in words (its key tells a listing from a place). */
	count: (value: number, key: string | number) => string;
	/** The disclosure's label ("Show more"). */
	more: string;
	shown?: number;
	columns?: keyof typeof COLUMNS;
}) {
	const rest = items.slice(shown);
	return (
		<div className={rhythm.group}>
			<LinkColumns items={items.slice(0, shown)} count={count} columns={columns} />
			{rest.length > 0 ? (
				<details className="group">
					<summary
						className={`${standaloneLink} cursor-pointer list-none gap-2 rounded-field text-ink [&::-webkit-details-marker]:hidden`}
					>
						<ChevronDownIcon className="size-5 group-open:rotate-180" />
						{more}
					</summary>
					<LinkColumns items={rest} count={count} columns={columns} />
				</details>
			) : null}
		</div>
	);
}
