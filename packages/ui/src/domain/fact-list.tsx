import {
	Children,
	cloneElement,
	Fragment,
	isValidElement,
	type ReactElement,
	type ReactNode,
} from "react";

export interface FactProps {
	label: string;
	/** The filled value. `null`, `undefined`, `false` or an empty string reads as not provided. */
	value?: ReactNode;
}

const isEmpty = (value: ReactNode) =>
	value === null ||
	value === undefined ||
	value === false ||
	(typeof value === "string" && value.trim() === "");

/**
 * One fact of a `FactList`: its label over its value, a `<dt>` and its `<dd>`. A label wider than
 * its column (a German, Finnish or Lithuanian compound in a narrow figure) breaks at a hyphen in
 * the page's language, else anywhere, and never runs into the next fact. Only long words are
 * hyphenated (ten letters, four on each side): a short one moves to the next line whole.
 */
export function Fact({ label, value }: FactProps) {
	return (
		<div className="flex min-w-0 flex-col gap-1">
			<dt className="text-body text-ink-muted hyphens-auto [hyphenate-limit-chars:10_4_4] [overflow-wrap:break-word]">
				{label}
			</dt>
			<dd className="text-body text-ink [overflow-wrap:break-word]">{value}</dd>
		</div>
	);
}

export interface FactListProps {
	/** `Fact`s, in fragments or conditions as the page needs; other rows are printed as they are. */
	children: ReactNode;
	/** The line that names the facts not provided ("Not provided: hours, languages"). */
	missing: (labels: string) => string;
	/** The grid of the facts, in place of as many 15rem columns as fit (the home's figures, in a row). */
	className?: string;
}

/**
 * The facts among `children`, flattened through fragments, and the labels of the empty ones.
 * Each row's key carries its fragment's, so rows of two fragments never share one.
 */
function sortFacts(children: ReactNode, filled: ReactNode[], empty: string[], path = "") {
	for (const child of Children.toArray(children)) {
		if (!isValidElement(child)) continue;
		const key = `${path}${child.key ?? ""}`;
		if (child.type === Fragment) {
			const props = (child as ReactElement<{ children?: ReactNode }>).props;
			sortFacts(props.children, filled, empty, `${key}/`);
		} else if (child.type === Fact) {
			const props = (child as ReactElement<FactProps>).props;
			if (isEmpty(props.value)) empty.push(props.label);
			else filled.push(cloneElement(child, { key }));
		} else {
			filled.push(cloneElement(child, { key }));
		}
	}
}

/**
 * A block of facts drawn like Astryx's metadata list, rendered on the server with no script:
 * Astryx's is a client module, loaded by every page that prints one or prefetches such a page.
 * Each label over its value, spaced, not ruled; one column on a phone and as many 15rem
 * columns as fit beside it; a `<dl>`, read as term then definition.
 * The facts not provided are never left out: they are named together on one muted line under
 * the others ("Not provided: hours, languages, website").
 */
export function FactList({ children, missing, className }: FactListProps) {
	const filled: ReactNode[] = [];
	const empty: string[] = [];
	sortFacts(children, filled, empty);
	return (
		<>
			{filled.length > 0 ? (
				<dl
					className={
						className ??
						"grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-x-8 gap-y-4"
					}
				>
					{filled}
				</dl>
			) : null}
			{empty.length > 0 ? (
				<p data-missing className="text-meta text-ink-muted">
					{missing(empty.join(", "))}
				</p>
			) : null}
		</>
	);
}
