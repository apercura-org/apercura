import "../astryx/styles";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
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

/** One fact of a `FactList`: its label over its value. */
export function Fact({ label, value }: FactProps) {
	return <MetadataListItem label={label}>{value}</MetadataListItem>;
}

export interface FactListProps {
	/** `Fact`s, in fragments or conditions as the page needs; other rows are printed as they are. */
	children: ReactNode;
	/** The line that names the facts not provided ("Not provided: hours, languages"). */
	missing: (labels: string) => string;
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
 * A block of facts as Astryx's metadata list: each label over its value, spaced, not ruled; one
 * column on a phone and as many as fit from 560 px; a `<dl>`, read as term then definition.
 * The facts not provided are never left out: they are named together on one muted line under
 * the others ("Not provided: hours, languages, website").
 */
export function FactList({ children, missing }: FactListProps) {
	const filled: ReactNode[] = [];
	const empty: string[] = [];
	sortFacts(children, filled, empty);
	return (
		<>
			{filled.length > 0 ? (
				<MetadataList columns="multi" label={{ position: "top" }}>
					{filled}
				</MetadataList>
			) : null}
			{empty.length > 0 ? (
				<p data-missing className="text-meta text-ink-muted">
					{missing(empty.join(", "))}
				</p>
			) : null}
		</>
	);
}
