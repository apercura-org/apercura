import type { Thing } from "schema-dts";
import { LINKS } from "./links";
import { BRAND } from "./seo";
import { siteOrigin } from "./site-url";
import { organizationNode, type SiteInput, siteNodes } from "./structured-data";

function apercura(): SiteInput {
	const origin = siteOrigin();
	return {
		origin,
		name: BRAND,
		logo: `${origin}/brand/apercura-logo.png`,
		sameAs: [LINKS.repository],
	};
}

/**
 * Apercura's `WebSite` and `Organization`, the same on both homes (`/` and `/fr`, and the
 * `noindex` homes of the other locales): the logo is the symbol on white at 512 px
 * (`/brand/apercura-logo.png`, a stable URL of its own), `sameAs` only real profiles of Apercura
 * (its public source repository).
 */
export function apercuraSiteNodes(): Thing[] {
	return siteNodes(apercura());
}

/** Apercura's `Organization` alone, the same node as on the homes: a guide's publisher. */
export function apercuraOrganizationNode(): Thing {
	return organizationNode(apercura());
}
