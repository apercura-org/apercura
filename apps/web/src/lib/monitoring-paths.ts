import { LOCALE_SEGMENTS } from "~/i18n/locales";
import { routing } from "~/i18n/routing";

/*
 * The path segments an error report may show as they are (@apercura/monitoring's scrubber):
 * the locales, the static segments of every page in every locale (`praticien`, `practitioner`,
 * `recherche`…) and the folders of src/app. Anything else in a URL (a practitioner's slug, a
 * place, a token, an id) becomes `:x`.
 */

/** The static folders of src/app (route handlers and special files); a test keeps it complete. */
export const APP_SEGMENTS = [
	".well-known",
	"a-propos",
	"accessibilite",
	"account-export",
	"admin",
	"affiche",
	"agenda",
	"annuaire",
	"api",
	"aujourdhui",
	"auth",
	"badges",
	"bienvenue",
	"brand",
	"c-est-moi",
	"cabinets-a-reprendre",
	"calcul-retrocession",
	"chiffres",
	"claim-documents",
	"claims",
	"collaborations",
	"commune",
	"conditions",
	"confidentialite",
	"connexion",
	"contacts",
	"contract",
	"contracts",
	"contrat",
	"documents",
	"desabonnement",
	"disponibilites",
	"donnees",
	"engagements",
	"equipe",
	"error",
	"etablissement",
	"export",
	"exports",
	"facturation",
	"fee-notes",
	"figures",
	"mt-openstreetmap.csv",
	"de-openstreetmap.csv",
	"is-openstreetmap.csv",
	"guides",
	"health",
	"horaires",
	"ics",
	"imports",
	"inscription",
	"international.xml",
	"invitation",
	"jobs",
	"journal",
	"licence",
	"licence-documents",
	"licences",
	"liste-attente",
	"locum",
	"mcp",
	"media",
	"mentions-legales",
	"messagerie",
	"messages",
	"messages-patients",
	"missions",
	"monitoring",
	"notifications",
	"nouveau",
	"nouvelle",
	"og",
	"open-source",
	"page",
	"page-views",
	"partager",
	"passation",
	"pharmacie-de-garde",
	"photo",
	"photos",
	"praticien",
	"preview",
	"pro",
	"professionnels",
	"profil",
	"pro-sw.js",
	"pro.webmanifest",
	"psc",
	"pulse",
	"pulse.js",
	"purge-claim-documents",
	"rdv",
	"recherche",
	"reglages",
	"releves",
	"remplacement",
	"remplacements",
	"retrait",
	"revalidate",
	"revendication-email",
	"revendications",
	"revendiquer",
	"robots.txt",
	"securite",
	"security.txt",
	"signalements",
	"signaler",
	"site",
	"sitemap.xml",
	"sitemaps",
	"statements",
	"statements-export",
	"statistiques",
	"status",
	"structures",
	"sur-votre-site",
	"tableau-de-bord",
	"theme.js",
	"trpc",
	"unsubscribe",
	"verification",
	"verification-email",
	"widget",
	"waitlist",
	"with-modules",
	"withdraw",
	"_ui",
] as const;

let segments: string[] | undefined;

/** Every segment an error report may keep. */
export function monitoringPathSegments(): string[] {
	if (segments) return segments;
	const found = new Set<string>([...LOCALE_SEGMENTS, ...APP_SEGMENTS]);
	for (const value of Object.values(routing.pathnames as Record<string, unknown>)) {
		const paths =
			typeof value === "string" ? [value] : Object.values(value as Record<string, string>);
		for (const path of paths) {
			for (const segment of path.split("/")) {
				if (segment && !segment.startsWith("[")) found.add(segment);
			}
		}
	}
	segments = [...found];
	return segments;
}
