/*
 * Some of France's public pages say what a module does: they link to its tools (`PublicTools`), or
 * state what it does with personal data and what it commits people to (the privacy notice and the
 * terms, ~/lib/legal/markets/fr-modules). These pages are static, and a module is switched on by
 * the environment the built app runs in: a page rendered during the build, or kept in the page
 * cache, cannot read it. Each such page therefore has a copy per set of modules switched on
 * (`app/[locale]/with-modules/[modules]/…`), and the proxy, which runs for each request, picks the
 * copy (`pageWithModules`, ~/server/public-modules). The address never shows it, and the page at
 * its own place is the one of a site with none of them on.
 */

/** The modules with a public page of their own: an address that answers 404 while they are off. */
export const TOOL_MODULES = ["contracts", "openings"] as const;

/**
 * Every module a public page speaks of, in the order the segment names them. A name holds no
 * hyphen, which separates them; and all of them together stay under 255 bytes, the longest name
 * of a folder, since the page cache writes a copy in one.
 *
 * A new name adds no page to the build: it renders one copy per page and locale, and a deployment,
 * which has one set of modules on, adds at most its own on the first request.
 */
export const PUBLIC_MODULES = [
	...TOOL_MODULES,
	"locum",
	"structures",
	"sites",
	"waitlist",
	"calendar",
	"messaging",
	"notifications",
	/** Notifications on a device: the part of them that a browser's push service relays. */
	"push",
	/** Messages about an appointment, between a practice and a patient. */
	"patientmessages",
	/** Reminders by text message. */
	"sms",
	/** The phone assistant. */
	"voice",
	/** Consultations by video. */
	"video",
	/** Rounds of home visits. */
	"rounds",
	/** Alerts when a practitioner near a place takes new patients. */
	"alerts",
	/** Calendar accounts, each where its credentials are configured. */
	"google",
	"microsoft",
	/** Days worked before a cancellation, and credit notes: part of `locum`. */
	"corrections",
	/** Agendas an establishment runs: part of `structures`. */
	"agendas",
	/** Claiming a page by a letter. */
	"letters",
	"billing",
	"territories",
	"opendata",
	/** The professional API, and the page where its keys are asked for. */
	"api",
	"apipage",
] as const;
export type PublicModule = (typeof PUBLIC_MODULES)[number];

/** The folder of the copies, under the locale. Asked for as an address, it answers 404. */
export const MODULES_SEGMENT = "with-modules";

/** The copy's `[modules]` segment: `contracts`, `openings` or `contracts-openings`. */
export const modulesParam = (modules: readonly PublicModule[]) => modules.join("-");

/**
 * The copy of the pages with tools built with the app; the others are rendered on their first
 * request, then kept.
 */
export const ALL_TOOLS_PARAM = modulesParam(TOOL_MODULES);

/** The same of the legal pages, which speak of every module. */
export const ALL_MODULES_PARAM = modulesParam(PUBLIC_MODULES);

/** The modules on, from the segment; none at the page's own place, which has no such segment. */
export function modulesOf(param: string | undefined): PublicModule[] {
	const named = param?.split("-") ?? [];
	return PUBLIC_MODULES.filter((module) => named.includes(module));
}

/** The params of a page that has these copies, at its own place or in one of them. */
export type ModulesParams = Promise<{ locale: string; modules?: string }>;
