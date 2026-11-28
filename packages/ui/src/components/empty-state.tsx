import type { ReactNode } from "react";
import { cn } from "../controls";

export interface EmptyStateProps {
	title: string;
	description?: ReactNode;
	/** The next step the visitor can take (a button or link). */
	action?: ReactNode;
	/** Heading level, so the empty state fits the page outline. */
	headingLevel?: 2 | 3 | 4;
	className?: string;
}

/**
 * Empty state, drawn like Astryx's `EmptyState` and rendered on the server (Astryx's announces
 * itself through a client hook): the title, what is missing in secondary text, then the next
 * step, centred in the space it fills.
 */
export function EmptyState({
	title,
	description,
	action,
	headingLevel = 2,
	className,
}: EmptyStateProps) {
	const Heading = `h${headingLevel}` as const;
	return (
		<div className={cn("flex flex-col items-center gap-4 px-6 py-8 text-center", className)}>
			<div className="flex max-w-[360px] flex-col items-center gap-1">
				<Heading className="type-subtitle text-ink">{title}</Heading>
				{description ? <div className="text-body text-ink-muted">{description}</div> : null}
			</div>
			{action ? (
				<div className="flex flex-wrap items-center justify-center gap-2">{action}</div>
			) : null}
		</div>
	);
}
