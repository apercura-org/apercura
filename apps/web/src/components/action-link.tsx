import { buttonStyles } from "@apercura/ui";
import NextLink from "next/link";
import type { ReactNode } from "react";

/** The accent button's classes, computed on the server: no style recipe ships to the browser. */
export const primaryAction = `${buttonStyles({ intent: "stamp", size: "lg" })} w-full`;

/**
 * A page's one primary action when it is a link (call the practice, go to the establishment's
 * page): a link drawn as the accent button, rendered on the server. It needs no script, so it
 * brings none: Astryx's button, a client component, would bring its tooltip and layer runtime
 * (about 95 KB of JavaScript) to every page that prints one, and to every listing that
 * prefetches such a page. An internal path is a Next link (client navigation); `tel:` stays an
 * anchor.
 */
export function ActionLink({
	href,
	icon,
	children,
}: {
	href: string;
	icon?: ReactNode;
	children: ReactNode;
}) {
	const content = (
		<>
			{icon ? <span className="inline-flex [&_svg]:size-5">{icon}</span> : null}
			{children}
		</>
	);
	return href.startsWith("/") && !href.startsWith("//") ? (
		<NextLink href={href} className={primaryAction}>
			{content}
		</NextLink>
	) : (
		<a href={href} className={primaryAction}>
			{content}
		</a>
	);
}
