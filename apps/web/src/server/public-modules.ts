import { marketOf } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import { routing } from "~/i18n/routing";
import { CONTRACT_GENERATOR_PATH } from "~/lib/locum-contract-path";
import { MODULES_SEGMENT, modulesParam, type PublicModule } from "~/lib/public-modules";
import { FEE_SPLIT_PATH } from "~/lib/retrocession-path";
import { contractsEnabled } from "./locum/config";
import { openingsEnabled } from "./openings/config";

/** The modules whose public page is served. Read for each request, never by a static page. */
export function publicModules(): PublicModule[] {
	return [
		...(contractsEnabled() ? (["contracts"] as const) : []),
		...(openingsEnabled() ? (["openings"] as const) : []),
	];
}

/** The static pages with a copy per set of modules, by public path: their locale and route. */
const PAGES = new Map(
	routing.locales
		.filter((locale) => marketOf(locale) === "FR")
		.flatMap((locale) =>
			(["/pro", FEE_SPLIT_PATH, CONTRACT_GENERATOR_PATH] as const).map(
				(href) => [getPathname({ locale, href }), { locale, href }] as const,
			),
		),
);

/** The route that serves a public path with the modules switched on; null for its own route. */
export function pageWithModules(pathname: string): string | null {
	const page = PAGES.get(pathname);
	const modules = page ? publicModules() : [];
	if (!page || modules.length === 0) return null;
	return `/${page.locale}/${MODULES_SEGMENT}/${modulesParam(modules)}${page.href}`;
}
