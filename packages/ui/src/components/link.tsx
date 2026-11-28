"use client";

import "../astryx/styles";
import { Link as AstryxLink, type LinkProps as AstryxLinkProps } from "@astryxdesign/core/Link";

/**
 * Gives every Astryx link below it (`Link`, a button or a list row with `href`) the app's link
 * component, so internal links navigate on the client (Astryx's principles, rule 8).
 */
export { LinkProvider } from "@astryxdesign/core/Link";

import { ArrowOutIcon } from "../icons";

export interface LinkProps
	extends Pick<
		AstryxLinkProps,
		"href" | "target" | "rel" | "download" | "onClick" | "ref" | "children" | "id"
	> {
	/** Primary text (`ink`, the default) or secondary text (`muted`). */
	tone?: "ink" | "muted";
	className?: string;
	/**
	 * Marks a link that leaves Apercura. Shows an arrow and, when given, appends
	 * this text for screen readers (for example "opens another site").
	 */
	externalLabel?: string;
}

/**
 * Astryx's `Link`, drawn by Astryx in primary or secondary text and always underlined, so it
 * never relies on colour. Inside client islands only: a server page prints a `link` class (the
 * app's `TextLink`) and ships no script for it.
 */
export function Link({ tone, className, externalLabel, children, ...props }: LinkProps) {
	return (
		<AstryxLink
			{...props}
			type="inherit"
			color={tone === "muted" ? "secondary" : "primary"}
			hasUnderline
			className={className}
		>
			{children}
			{externalLabel ? (
				<>
					<ArrowOutIcon className="ms-1 inline size-[0.85em] align-[-0.05em]" />
					<span className="sr-only"> ({externalLabel})</span>
				</>
			) : null}
		</AstryxLink>
	);
}
