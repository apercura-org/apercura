"use client";

import Link from "next/link";
import { type ComponentProps, useCallback, useEffect, useState } from "react";
import { RETURN_PARAM } from "~/lib/return-param";

/**
 * Query parameters that carry the state of a page across a language switch:
 * where to go back after signing in or up, the RPPS or the FINESS number of a claim, a search and
 * its page, the open booking panel, the town of a frame to copy. Anything else (tokens, error flags) is
 * dropped.
 */
const KEPT_PARAMS = [
	RETURN_PARAM,
	"rpps",
	"finess",
	"quoi",
	"ou",
	"pres",
	"page",
	"rdv",
	"lieu",
] as const;

type PageState = { query: Record<string, string> | null; hash: string | null };

const NO_STATE: PageState = { query: null, hash: null };

function readState(keepHash: boolean): PageState {
	const params = new URLSearchParams(window.location.search);
	const query: Record<string, string> = {};
	for (const key of KEPT_PARAMS) {
		const value = params.get(key);
		if (value !== null) query[key] = value;
	}
	const hash = keepHash && window.location.hash.length > 1 ? window.location.hash : null;
	return { query: Object.keys(query).length > 0 ? query : null, hash };
}

const sameState = (a: PageState, b: PageState) =>
	a.hash === b.hash && JSON.stringify(a.query) === JSON.stringify(b.query);

/** `href` with the page's state: its query parameters (over the link's own) and its fragment. */
function withState(href: string, { query, hash }: PageState): string {
	const [path = "", search] = href.split("?");
	const params = new URLSearchParams(search);
	for (const [key, value] of Object.entries(query ?? {})) params.set(key, value);
	const merged = params.toString();
	return `${path}${merged && `?${merged}`}${hash ?? ""}`;
}

/**
 * A link to the current page in another language. Rendered as the bare page
 * (the HTML stays cacheable); in the browser it adds the allowlisted query
 * parameters of the current URL and, with `keepHash`, its fragment (the
 * appointment token of `/rdv`, which never reaches the server).
 *
 * The header of every public page holds it: it takes the public path the
 * server wrote (`getPathname`), as `~/i18n/navigation`'s `Link` would bring the
 * whole route table and the markets' slugs to the browser.
 */
export function LocaleSwitchLink({
	href,
	keepHash = false,
	...props
}: Omit<ComponentProps<typeof Link>, "href"> & { href: string; keepHash?: boolean }) {
	const [state, setState] = useState<PageState>(NO_STATE);
	const sync = useCallback(() => {
		const next = readState(keepHash);
		setState((current) => (sameState(current, next) ? current : next));
	}, [keepHash]);

	useEffect(() => {
		sync();
		window.addEventListener("hashchange", sync);
		window.addEventListener("popstate", sync);
		return () => {
			window.removeEventListener("hashchange", sync);
			window.removeEventListener("popstate", sync);
		};
	}, [sync]);

	return (
		<Link
			{...props}
			href={withState(href, state)}
			// A language switch is rare: never prefetched.
			prefetch={false}
			// The URL can change without an event (a panel opened in place): read it again first.
			onPointerEnter={sync}
			onPointerDown={sync}
			onFocus={sync}
		/>
	);
}
