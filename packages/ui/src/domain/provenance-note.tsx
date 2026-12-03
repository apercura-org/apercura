import { cn } from "../controls";

export interface ProvenanceNoteProps {
	/** "Source", in the page language. */
	sourceLabel: string;
	/** Name of the data source, e.g. "Annuaire Santé (ANS)". */
	source: string;
	/** Link to the source dataset, when public. */
	sourceHref?: string;
	/** "Updated", in the page language. */
	updatedLabel: string;
	/** ISO date (YYYY-MM-DD) the facts last changed with the source. */
	updatedAt: string;
	/** "Checked against the source", in the page language: the label of `checkedAt`. */
	checkedLabel?: string;
	/**
	 * ISO date (YYYY-MM-DD) the source was last read, the facts found unchanged: the data page's
	 * "sources last checked". Printed only when later than `updatedAt`.
	 */
	checkedAt?: string | null;
	/** "Source dates", in the page language: the label of `sourceDates`. */
	sourceDatesLabel?: string;
	/**
	 * How old the source's own content is, where its publisher dates it behind the refresh
	 * ("2024–2025 edition", "as of March 2018"), already worded.
	 */
	sourceDates?: string | null;
	/** BCP 47 locale used to print the date. */
	locale: string;
	/** Screen-reader suffix for the external source link, e.g. "opens another site". */
	externalLabel?: string;
	className?: string;
}

/**
 * The day the source was last checked, when it says more than the day the facts last changed:
 * later than it (ISO dates compare as strings). Null otherwise.
 */
export function laterCheck(updatedAt: string, checkedAt: string | null | undefined): string | null {
	return checkedAt && checkedAt > updatedAt ? checkedAt : null;
}

/**
 * Where facts come from and when, printed under them like the source line of a form: the
 * register, the date the facts last changed with it, the date it was last checked when that is
 * later (the date the data page gives, #354), then how old the register's own content is where
 * its publisher dates it behind the import.
 */
export function ProvenanceNote({
	sourceLabel,
	source,
	sourceHref,
	updatedLabel,
	updatedAt,
	checkedLabel,
	checkedAt,
	sourceDatesLabel,
	sourceDates,
	locale,
	externalLabel,
	className,
}: ProvenanceNoteProps) {
	const format = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" });
	const long = (value: string) => format.format(new Date(`${value}T00:00:00Z`));
	const checked = checkedLabel ? laterCheck(updatedAt, checkedAt) : null;
	return (
		<p className={cn("flex flex-wrap gap-x-5 gap-y-0.5 pt-2 text-meta text-ink-muted", className)}>
			<span>
				<span className="type-caption me-1.5 text-ink">{sourceLabel}</span>
				{sourceHref ? (
					<a
						href={sourceHref}
						className="text-ink-muted underline decoration-1 underline-offset-[0.2em] hover:decoration-2"
					>
						{source}
						{externalLabel ? <span className="sr-only"> ({externalLabel})</span> : null}
					</a>
				) : (
					source
				)}
			</span>
			<span>
				<span className="type-caption me-1.5 text-ink">{updatedLabel}</span>
				<time dateTime={updatedAt}>{long(updatedAt)}</time>
			</span>
			{checked ? (
				<span data-checked="">
					<span className="type-caption me-1.5 text-ink">{checkedLabel}</span>
					<time dateTime={checked}>{long(checked)}</time>
				</span>
			) : null}
			{sourceDates && sourceDatesLabel ? (
				<span data-source-dates="">
					<span className="type-caption me-1.5 text-ink">{sourceDatesLabel}</span>
					{sourceDates}
				</span>
			) : null}
		</p>
	);
}
