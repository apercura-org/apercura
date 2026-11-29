import type { ReactNode } from "react";
import { cn } from "../controls";

/*
 * A table of data rendered on the server, drawn like Astryx's `Table` (balanced density, a
 * divider between rows, header cells in the secondary text colour) from the theme's variables.
 * Astryx's `Table` is a client module of about 220 KB of JavaScript (gzip) with its plugins:
 * a static table on a public page needs none, and its pages are prefetched from every other
 * page, so they stay within the script budget (apps/web/lighthouserc.cjs).
 *
 * `stacked` rows read as label-over-value pairs below 768 px, each cell under its column's name
 * (`DataTableCell`'s `label`), so a narrow screen never scrolls sideways.
 */

export interface DataTableProps {
	/** The table's name: its caption, read first by screen readers (a Markdown table has none). */
	caption?: ReactNode;
	/** Prints the caption for screen readers only (a heading already names the table). */
	captionHidden?: boolean;
	/** Stacks each row below 768 px. */
	stacked?: boolean;
	/** The id of a heading that names the table, instead of a caption. */
	"aria-labelledby"?: string;
	className?: string;
	children: ReactNode;
}

export function DataTable({
	caption,
	captionHidden,
	stacked,
	className,
	children,
	...props
}: DataTableProps) {
	return (
		<table
			{...props}
			data-stacked={stacked || undefined}
			className={cn(
				"group/table w-full border-collapse text-left text-body text-ink",
				stacked && "max-md:block",
				className,
			)}
		>
			{caption ? (
				<caption className={captionHidden ? "sr-only" : "pb-3 text-left type-title"}>
					{caption}
				</caption>
			) : null}
			{children}
		</table>
	);
}

export function DataTableHeader({ children }: { children: ReactNode }) {
	return (
		<thead className="group-data-stacked/table:max-md:sr-only">
			<tr className="border-b border-rule-soft">{children}</tr>
		</thead>
	);
}

export function DataTableBody({ children }: { children: ReactNode }) {
	return <tbody className="group-data-stacked/table:max-md:block">{children}</tbody>;
}

export function DataTableRow({ children, className }: { children: ReactNode; className?: string }) {
	return (
		<tr
			className={cn(
				"border-b border-rule-soft last:border-b-0",
				"group-data-stacked/table:max-md:block group-data-stacked/table:max-md:py-3",
				className,
			)}
		>
			{children}
		</tr>
	);
}

const cellBox =
	"px-3 py-3 align-top first:ps-0 last:pe-0 group-data-stacked/table:max-md:block group-data-stacked/table:max-md:px-0 group-data-stacked/table:max-md:py-1";

/** Where a cell's content sits: at the start (text), or at the end (figures that line up). */
type CellAlign = "start" | "end";

/** A column's header. */
export function DataTableHeaderCell({
	children,
	align,
	className,
}: {
	children: ReactNode;
	align?: CellAlign;
	className?: string;
}) {
	return (
		<th
			scope="col"
			className={cn(
				"px-3 pt-2 pb-3 align-bottom text-meta font-semibold text-ink-muted first:ps-0 last:pe-0",
				align === "end" ? "text-end" : "text-start",
				className,
			)}
		>
			{children}
		</th>
	);
}

export interface DataTableCellProps {
	children: ReactNode;
	/** The row's header cell (`<th scope="row">`), the row's name. */
	rowHeader?: boolean;
	/** The column's name, printed over the value while the row is stacked. */
	label?: ReactNode;
	align?: CellAlign;
	className?: string;
}

export function DataTableCell({
	children,
	rowHeader,
	label,
	align,
	className,
}: DataTableCellProps) {
	const content = (
		<>
			{label ? (
				<span className="hidden text-meta font-semibold text-ink-muted group-data-stacked/table:max-md:block">
					{label}
				</span>
			) : null}
			{children}
		</>
	);
	return rowHeader ? (
		<th
			scope="row"
			className={cn(cellBox, "font-normal", align === "end" ? "text-end" : "text-start", className)}
		>
			{content}
		</th>
	) : (
		<td className={cn(cellBox, align === "end" && "text-end", className)}>{content}</td>
	);
}
