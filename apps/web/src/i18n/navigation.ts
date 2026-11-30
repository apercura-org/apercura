import NextLink from "next/link";
import {
	permanentRedirect as nextPermanentRedirect,
	redirect as nextRedirect,
} from "next/navigation";
import { createNavigation } from "next-intl/navigation";
import { type ComponentProps, createElement } from "react";
import { institutionPath, isInstitutionSlug } from "~/lib/institution-path";
import { routing } from "./routing";

const navigation = createNavigation(routing);

export const { usePathname, useRouter } = navigation;

/** A typed internal link target: a known pathname, with its params when dynamic. */
export type Href = Parameters<typeof navigation.getPathname>[0]["href"];

/**
 * The public path of a Croatian institution's page or sub-page (`/hr/ustanova/…`,
 * ~/lib/institution-path), or null for any other target: an institution is served by the
 * practitioner route, but published under its own segment.
 */
function institutionTarget(href: unknown): string | null {
	if (typeof href !== "object" || href === null) return null;
	const { pathname, params } = href as { pathname?: unknown; params?: { slug?: unknown } };
	if (typeof pathname !== "string" || !pathname.startsWith("/praticien/[slug]")) return null;
	const slug = params?.slug;
	if (typeof slug !== "string" || !isInstitutionSlug(slug)) return null;
	return institutionPath(navigation.getPathname({ href: href as Href, locale: "hr-HR" }));
}

/** next-intl's `getPathname`, with Croatian institutions under their own segment. */
export const getPathname: typeof navigation.getPathname = (args) =>
	institutionTarget(args.href) ?? institutionPath(navigation.getPathname(args));

/** next-intl's `Link`, with Croatian institutions under their own segment. */
export const Link = ((props: ComponentProps<typeof navigation.Link>) => {
	const target = institutionTarget(props.href);
	if (!target) return createElement(navigation.Link, props);
	const { href: _href, locale: _locale, ...rest } = props as typeof props & { locale?: string };
	return createElement(NextLink, { ...(rest as object), href: target } as ComponentProps<
		typeof NextLink
	>);
}) as typeof navigation.Link;

// Explicit annotations, so TypeScript narrows after these never-returning calls.
export const redirect: typeof navigation.redirect = (args, type) => {
	const target = institutionTarget(args.href);
	return target ? nextRedirect(target, type) : navigation.redirect(args, type);
};
export const permanentRedirect: typeof navigation.permanentRedirect = (args, type) => {
	const target = institutionTarget(args.href);
	return target ? nextPermanentRedirect(target, type) : navigation.permanentRedirect(args, type);
};
