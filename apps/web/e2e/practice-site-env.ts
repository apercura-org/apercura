import { NOTIFICATIONS_PORT, NOTIFICATIONS_URL } from "./notifications-env";

/**
 * Practice sites (`practice-site.spec.ts`) run on the second server, the one with the features
 * that are off by default. Browsers resolve every name under `localhost` to the machine itself,
 * so each site has its own host here, as with a wildcard domain.
 */
export const PRACTICE_SITES_URL = NOTIFICATIONS_URL;

const PRACTICE_SITE_DOMAIN = "sites.localhost";

export const E2E_PRACTICE_SITE_ENV = { FEATURE_PRACTICE_SITES: "true", PRACTICE_SITE_DOMAIN };

/** The origin of a site on its own host. */
export const practiceSiteOrigin = (slug: string) =>
	`http://${slug}.${PRACTICE_SITE_DOMAIN}:${NOTIFICATIONS_PORT}`;
