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
	/** ISO date (YYYY-MM-DD) of the last refresh from the source. */
	updatedAt: string;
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
 * Where facts come from and when they were last imported, printed under them like the source
 * line of a form: the register, then the date, then how old the register's own content is where
 * its publisher dates it behind the import.
 */
export function ProvenanceNote({
	sourceLabel,
	source,
	sourceHref,
	updatedLabel,
	updatedAt,
	sourceDatesLabel,
	sourceDates,
	locale,
	externalLabel,
	className,
}: ProvenanceNoteProps) {
	const date = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(
		new Date(`${updatedAt}T00:00:00Z`),
	);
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
				<time dateTime={updatedAt}>{date}</time>
			</span>
			{sourceDates && sourceDatesLabel ? (
				<span data-source-dates="">
					<span className="type-caption me-1.5 text-ink">{sourceDatesLabel}</span>
					{sourceDates}
				</span>
			) : null}
		</p>
	);
}
