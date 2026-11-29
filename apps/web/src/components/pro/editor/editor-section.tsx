import type { ReactNode } from "react";

/**
 * A section of the page editor: its heading and one line saying what it holds, with an
 * optional control on the heading's line (a visibility switch, a "required" badge). Set apart
 * from the next by whitespace alone.
 */
export function EditorSection({
	id,
	title,
	aside,
	lead,
	children,
}: {
	id: string;
	title: string;
	aside?: ReactNode;
	lead?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section aria-labelledby={id} className="flex flex-col gap-4">
			<div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
				<div className="flex flex-col gap-2">
					<h2 id={id} className="type-title text-ink">
						{title}
					</h2>
					{lead ? <p className="max-w-[60ch] text-meta text-ink-muted">{lead}</p> : null}
				</div>
				{aside}
			</div>
			{children}
		</section>
	);
}

/** Messages of `Editor.issues`; any other validation message reads as "invalid". */
export const KNOWN_ISSUES = new Set([
	"tooLong",
	"markup",
	"required",
	"range",
	"website",
	"postcode",
]);

/** The `Editor.issues` key of a validation message. */
export const issueKey = (code: string) =>
	`issues.${KNOWN_ISSUES.has(code) ? code : "invalid"}` as const;

/** A typed amount ("45", "45,50"), or NaN when it is not a number. */
export const toNumber = (value: string) => {
	const parsed = Number(value.replace(",", ".").replace(/\s/g, ""));
	return value.trim() === "" || Number.isNaN(parsed) ? Number.NaN : parsed;
};
