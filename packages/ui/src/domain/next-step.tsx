import type { ReactNode } from "react";
import { Card } from "../components/card";
import { InfoIcon } from "../icons";

export interface NextStepProps {
	/** What the block is about, e.g. "Appointments": its heading and its region's name. */
	title: string;
	/** What the patient can do, in one plain sentence. */
	statement: ReactNode;
	/** The state, for styles and tests: `book`, `call`, `establishment`, `locum`, `notice`. */
	kind: string;
	/** No action is possible: the statement is a notice, marked with an icon. */
	isNotice?: boolean;
	/** The next free slot, e.g. { label: "Next free time", value: "Tuesday 24 November, 09:30" }. */
	nextSlot?: { label: string; value: string } | null;
	/** The one primary action (an `ActionButton`, or the booking launcher). */
	action?: ReactNode;
	/** Another way to do it, as a text link (e.g. "Call 01 00 00 00 00"). */
	secondary?: ReactNode;
	/** Extra guidance, in small print. */
	hint?: ReactNode;
	headingLevel?: 2 | 3 | 4;
}

/**
 * "What can I do next?": the one contained block of a practitioner's page, on a card with a
 * border and no shadow, its inside on the page's spacing (24 px, 32 px from 768 px). Every state
 * says plainly what the patient can actually do; its action is the page's one primary button.
 */
export function NextStep({
	title,
	statement,
	kind,
	isNotice = false,
	nextSlot,
	action,
	secondary,
	hint,
	headingLevel = 2,
}: NextStepProps) {
	const Heading = `h${headingLevel}` as const;
	return (
		<Card padding={0}>
			<section data-kind={kind} aria-label={title} className="flex flex-col gap-4 p-6 md:p-8">
				<Heading className="type-title text-ink">{title}</Heading>
				<p className="flex items-start gap-2 text-body text-ink">
					{isNotice ? <InfoIcon className="mt-1 size-5 shrink-0" /> : null}
					<span>{statement}</span>
				</p>
				{nextSlot ? (
					<p className="flex flex-col gap-1">
						<span className="text-meta text-ink-muted">{nextSlot.label}</span>
						<span className="tabular text-lead font-semibold text-ink">{nextSlot.value}</span>
					</p>
				) : null}
				{action || secondary ? (
					<div className="flex flex-col gap-2">
						{action}
						{secondary}
					</div>
				) : null}
				{hint ? <p className="text-meta text-ink-muted">{hint}</p> : null}
			</section>
		</Card>
	);
}
