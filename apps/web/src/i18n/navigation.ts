import NextLink from "next/link";
import {
	permanentRedirect as nextPermanentRedirect,
	redirect as nextRedirect,
} from "next/navigation";
import { useLocale } from "next-intl";
import { createNavigation } from "next-intl/navigation";
import { type ComponentProps, createElement } from "react";
import { institutionPath, isInstitutionSlug } from "~/lib/institution-path";
import { hasLocalizedSlugs, localizedSlugPath } from "~/lib/localized-slugs";
import { type Locale, routing } from "./routing";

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

/**
 * The public path of a listing or directory page in a language that writes its own slugs
 * (`/ch-fr/pharmacies/geneve` for `apotheke` in `geneve`, ~/lib/localized-slugs), or null when
 * next-intl's path is already the public one.
 */
function localizedTarget(href: unknown, locale: Locale): string | null {
	if (typeof href !== "object" || href === null || !hasLocalizedSlugs(locale)) return null;
	const plain = navigation.getPathname({ href: href as Href, locale });
	const localized = localizedSlugPath(plain);
	return localized === plain ? null : localized;
}

/**
 * next-intl's `getPathname`, with Croatian institutions under their own segment and the
 * listing and place slugs of Switzerland's and Belgium's languages in that language.
 */
export const getPathname: typeof navigation.getPathname = (args) =>
	institutionTarget(args.href) ?? localizedSlugPath(institutionPath(navigation.getPathname(args)));

/**
 * next-intl's `Link`, with Croatian institutions under their own segment and the listing and
 * place slugs of Switzerland's and Belgium's languages in that language.
 */
export const Link = ((props: ComponentProps<typeof navigation.Link>) => {
	const current = useLocale() as Locale;
	const { href: _href, locale: _locale, ...rest } = props as typeof props & { locale?: Locale };
	const target = institutionTarget(props.href) ?? localizedTarget(props.href, _locale ?? current);
	if (!target) return createElement(navigation.Link, props);
	return createElement(NextLink, { ...(rest as object), href: target } as ComponentProps<
		typeof NextLink
	>);
}) as typeof navigation.Link;

/** The public path of a redirect's target, when next-intl's is not it (see `getPathname`). */
function redirectTarget(args: Parameters<typeof navigation.getPathname>[0]): string | null {
	return institutionTarget(args.href) ?? localizedTarget(args.href, args.locale as Locale);
}

// Explicit annotations, so TypeScript narrows after these never-returning calls.
export const redirect: typeof navigation.redirect = (args, type) => {
	const target = redirectTarget(args);
	return target ? nextRedirect(target, type) : navigation.redirect(args, type);
};
export const permanentRedirect: typeof navigation.permanentRedirect = (args, type) => {
	const target = redirectTarget(args);
	return target ? nextPermanentRedirect(target, type) : navigation.permanentRedirect(args, type);
};
