import { ArrowOutIcon, cn } from "@apercura/ui";
import NextLink from "next/link";
import type { ReactNode } from "react";

export interface TextLinkProps {
	/** A localized internal path (`getPathname`), or a `tel:`, `mailto:` or outside URL. */
	href: string;
	tone?: "ink" | "muted";
	className?: string;
	rel?: string;
	id?: string;
	lang?: string;
	/** Marks a link that leaves Apercura: an arrow, and this text for screen readers. */
	externalLabel?: string;
	children: ReactNode;
}

/**
 * The text link of the pages Astryx draws natively, rendered on the server: Astryx's `Link` is a
 * client component that brings Astryx's tooltip and layer runtime with it, over 100 KB of
 * JavaScript on every page that prints one (and on every page that prefetches it). Drawn like
 * Astryx's (`link`, `link-muted` in `theme.css`), underlined so it never relies on colour. An internal path is a Next link (client
 * navigation and prefetch, the `next/link` that `~/i18n/navigation`'s `Link` renders, given the
 * localized path); `tel:`, `?query` and other sites stay anchors.
 */
export function TextLink({
	href,
	tone,
	className,
	externalLabel,
	children,
	...props
}: TextLinkProps) {
	const content = (
		<>
			{children}
			{externalLabel ? (
				<>
					<ArrowOutIcon className="ms-1 inline size-[0.85em] align-[-0.05em]" />
					<span className="sr-only"> ({externalLabel})</span>
				</>
			) : null}
		</>
	);
	const style = cn(tone === "muted" ? "link-muted" : "link", className);
	if (href.startsWith("/") && !href.startsWith("//")) {
		return (
			<NextLink href={href} className={style} {...props}>
				{content}
			</NextLink>
		);
	}
	return (
		<a href={href} className={style} {...props}>
			{content}
		</a>
	);
}
