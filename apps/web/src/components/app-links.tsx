"use client";

import { LinkProvider } from "@apercura/ui";
import NextLink from "next/link";
import type { AnchorHTMLAttributes, ReactNode, Ref } from "react";

type AnchorProps = AnchorHTMLAttributes<HTMLAnchorElement> & { ref?: Ref<HTMLAnchorElement> };

/**
 * The anchor Astryx's links render. An internal path is a Next link: client navigation and
 * prefetch. The paths come localized already (`getPathname`, as `~/i18n/navigation`'s `Link`
 * renders them), so this is the `next/link` that `Link` renders, given the localized path; a
 * typed `Link` would localize it a second time. `tel:`, `?query` and other sites stay anchors.
 */
function AppLink({ href, ...props }: AnchorProps) {
	if (href?.startsWith("/") && !href.startsWith("//")) {
		return <NextLink href={href} {...props} />;
	}
	return <a href={href} {...props} />;
}

/** Gives the Astryx links of a page (links, buttons and rows with `href`) Next's navigation. */
export function AppLinks({ children }: { children: ReactNode }) {
	return <LinkProvider component={AppLink}>{children}</LinkProvider>;
}
