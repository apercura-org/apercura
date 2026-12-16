/**
 * The rules of a practice site, the small web site a practitioner publishes from their claimed
 * page: its address, its sections, its legal facts. Pure: the editor, the service, the proxy and
 * the static export read the same ones.
 */
import { hasValidLuhnChecksum } from "./rpps";
import { slugify } from "./slugify";

/** The looks a site can have. The first one is the default. */
export const PRACTICE_SITE_THEMES = ["paper", "lagoon", "mist", "ink"] as const;
export type PracticeSiteTheme = (typeof PRACTICE_SITE_THEMES)[number];

/** Every section a site can show, in the order a new site starts with. */
export const PRACTICE_SITE_SECTIONS = [
	"presentation",
	"practitioners",
	"hours",
	"fees",
	"languages",
	"access",
	"practical",
] as const;
export type PracticeSiteSectionKind = (typeof PRACTICE_SITE_SECTIONS)[number];
export interface PracticeSiteSection {
	kind: PracticeSiteSectionKind;
	visible: boolean;
}

export const PRACTICE_SITE_LIMITS = {
	slugMin: 3,
	/** A DNS label holds 63 characters: the slug is one when the instance serves sites by host. */
	slugMax: 63,
	welcome: 2000,
	legalName: 160,
	legalAddress: 300,
} as const;

/**
 * Addresses nobody can take: names a visitor or a mail client would read as the instance itself,
 * as an authority or as an emergency service, and host names with a technical meaning under a
 * wildcard domain.
 */
const RESERVED_SLUGS: ReadonlySet<string> = new Set(
	[
		// Host names with a meaning of their own.
		"www api app admin root mail smtp imap pop pop3 webmail mx mta-sts autoconfig autodiscover",
		"ftp sftp ssh vpn ns ns1 ns2 ns3 dns cdn static assets media img images files download s3",
		"localhost local internal intranet staging preprod preview test dev demo example status",
		"server proxy gateway monitoring metrics grafana wpad isatap dmarc postmaster hostmaster",
		"webmaster abuse security noreply no-reply ssl tls cert certificate acme",
		// The instance and its pages.
		"apercura site sites pro account accounts login signin signup connexion inscription compte",
		"auth oauth sso password support help aide contact legal mentions-legales privacy",
		"confidentialite cookies about blog news docs doc billing payment paiement export null",
		"undefined practice-site practice-sites",
		// Authorities, insurers and emergency services.
		"ameli cpam cnam assurance-maladie mon-espace-sante sante ars ans has ansm cnil gouv",
		"gouvernement ministere ministere-sante ordre ordre-medecins ordre-des-medecins",
		"conseil-national-ordre doctolib carte-vitale vitale samu smur pompiers police gendarmerie",
		"urgence urgences emergency sos sos-medecins garde pharmacie-de-garde 112 114 115 116117 119",
	].flatMap((words) => words.split(" ")),
);

/** Why an address is refused, or null: its shape first, then the reserved words. */
export type PracticeSiteSlugProblem = "length" | "format" | "reserved";

export function practiceSiteSlugProblem(slug: string): PracticeSiteSlugProblem | null {
	if (slug.length < PRACTICE_SITE_LIMITS.slugMin || slug.length > PRACTICE_SITE_LIMITS.slugMax) {
		return "length";
	}
	// Single hyphens only: `ab--…` is how DNS writes encoded names (`xn--`), which could look like
	// another name in the address bar.
	if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return "format";
	return RESERVED_SLUGS.has(slug) ? "reserved" : null;
}

/** The address proposed for a name ("Cabinet du Dr Ève Ångström" → `cabinet-du-dr-eve-angstrom`). */
export function practiceSiteSlugFor(name: string): string {
	const slug = slugify(name).slice(0, PRACTICE_SITE_LIMITS.slugMax).replace(/-+$/, "");
	return practiceSiteSlugProblem(slug) === null ? slug : "";
}

/** A new site's sections: all of them, shown, in the usual order. */
export function defaultPracticeSiteSections(): PracticeSiteSection[] {
	return PRACTICE_SITE_SECTIONS.map((kind) => ({ kind, visible: true }));
}

/**
 * Sections as stored, made complete: unknown and repeated kinds are dropped, and a kind added
 * since the site was saved comes last and hidden, so that a release never publishes something its
 * owner did not choose.
 */
export function parsePracticeSiteSections(value: unknown): PracticeSiteSection[] {
	const sections: PracticeSiteSection[] = [];
	const known = new Set<string>(PRACTICE_SITE_SECTIONS);
	for (const entry of Array.isArray(value) ? value : []) {
		const { kind, visible } = (entry ?? {}) as Partial<PracticeSiteSection>;
		if (typeof kind !== "string" || !known.delete(kind)) continue;
		sections.push({ kind: kind as PracticeSiteSectionKind, visible: visible === true });
	}
	for (const kind of PRACTICE_SITE_SECTIONS) {
		if (known.has(kind)) sections.push({ kind, visible: false });
	}
	return sections;
}

/** La Poste's SIREN: its establishments follow a key of their own. */
const LA_POSTE_SIREN = "356000000";

/** The digits of a SIRET as typed (`123 456 789 00012`), or null when it is not one. */
export function normalizeSiret(value: string): string | null {
	const digits = value.replace(/[\s.-]/g, "");
	if (!/^\d{14}$/.test(digits) || /^0+$/.test(digits)) return null;
	const valid =
		hasValidLuhnChecksum(digits) ||
		(digits.startsWith(LA_POSTE_SIREN) &&
			[...digits].reduce((sum, digit) => sum + Number(digit), 0) % 5 === 0);
	return valid ? digits : null;
}

/**
 * The domain sites are served under, from the instance's setting (`sites.example.org`): lower
 * case, without a port nor a trailing dot. Null when the value is not a domain name.
 */
export function parsePracticeSiteDomain(value: string | undefined): string | null {
	const domain = (value ?? "").trim().toLowerCase();
	return domain.length <= 190 && DOMAIN.test(domain) ? domain : null;
}

const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * What a request's `Host` names, under the domain of the sites:
 *
 * - `{ slug }`: `{slug}.{domain}`, one label whose shape an address can have;
 * - `"unknown"`: the domain itself, or a name under it that no site can have;
 * - null: another host, none of our business.
 *
 * The value comes from the network: it is only compared, never echoed, and anything that is not a
 * plain host name with an optional port is another host.
 */
export function practiceSiteHost(
	host: string | null | undefined,
	domain: string | null,
): { slug: string } | "unknown" | null {
	if (!domain || !host || host.length > 260) return null;
	const match = /^([a-z0-9._-]+?)\.?(?::\d{1,5})?$/i.exec(host);
	const name = match?.[1]?.toLowerCase();
	if (!name) return null;
	if (name === domain) return "unknown";
	if (!name.endsWith(`.${domain}`)) return null;
	const label = name.slice(0, -domain.length - 1);
	return practiceSiteSlugProblem(label) === null ? { slug: label } : "unknown";
}
