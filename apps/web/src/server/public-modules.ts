import { marketOf } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import { routing } from "~/i18n/routing";
import { GUIDE_MODULES } from "~/lib/guides/modules";
import { CONTRACT_GENERATOR_PATH } from "~/lib/locum-contract-path";
import {
	MODULES_SEGMENT,
	modulesParam,
	PUBLIC_MODULES,
	type PublicModule,
	TOOL_MODULES,
} from "~/lib/public-modules";
import { FEE_SPLIT_PATH } from "~/lib/retrocession-path";
import { billingEnabled } from "./billing/config";
import { accountProviders } from "./booking/calendar-sync/accounts/config";
import { calendarSyncEnabled } from "./booking/calendar-sync/config";
import { homeRoundsEnabled, patientMessagesEnabled, waitlistEnabled } from "./booking/config";
import { claimLettersEnabled } from "./claims/letters/config";
import { contractsEnabled, correctionsEnabled, locumEnabled } from "./locum/config";
import { messagingEnabled } from "./messaging/config";
import { newPatientAlertsEnabled } from "./new-patient-alerts/config";
import { notificationsEnabled, vapidKeys } from "./notifications/config";
import { openDataEnabled } from "./open-data/config";
import { openingsEnabled } from "./openings/config";
import { practiceSitesEnabled } from "./practice-site/config";
import { proApiEnabled, proApiPageEnabled } from "./pro-api/config";
import { smsEnabled } from "./sms/config";
import { structureAgendasEnabled } from "./structures/agendas/config";
import { structuresEnabled } from "./structures/config";
import { teleconsultationEnabled } from "./teleconsultation/config";
import { territoriesEnabled } from "./territories/config";
import { voiceAssistantEnabled } from "./voice/enabled";

const SWITCHED_ON: Readonly<Record<PublicModule, () => boolean>> = {
	contracts: () => contractsEnabled(),
	openings: () => openingsEnabled(),
	locum: () => locumEnabled(),
	structures: () => structuresEnabled(),
	sites: () => practiceSitesEnabled(),
	waitlist: () => waitlistEnabled(),
	calendar: () => calendarSyncEnabled(),
	messaging: () => messagingEnabled(),
	notifications: () => notificationsEnabled(),
	push: () => notificationsEnabled() && vapidKeys() !== null,
	patientmessages: () => patientMessagesEnabled(),
	sms: () => smsEnabled(),
	voice: () => voiceAssistantEnabled(),
	video: () => teleconsultationEnabled(),
	rounds: () => homeRoundsEnabled(),
	alerts: () => newPatientAlertsEnabled(),
	google: () => accountProviders().includes("google"),
	microsoft: () => accountProviders().includes("microsoft"),
	corrections: () => correctionsEnabled(),
	agendas: () => structureAgendasEnabled(),
	letters: () => claimLettersEnabled(),
	billing: () => billingEnabled(),
	territories: () => territoriesEnabled(),
	opendata: () => openDataEnabled(),
	api: () => proApiEnabled(),
	apipage: () => proApiPageEnabled(),
};

/** The modules switched on. Read for each request, never by a static page. */
export function publicModules(): PublicModule[] {
	return PUBLIC_MODULES.filter((module) => SWITCHED_ON[module]());
}

const FRANCE = routing.locales.filter((locale) => marketOf(locale) === "FR");

/** The pages with a copy per set of modules, and the modules each one speaks of. */
const COPIED = [
	...(["/pro", FEE_SPLIT_PATH, CONTRACT_GENERATOR_PATH] as const).map(
		(href) => ({ href, modules: TOOL_MODULES }) as const,
	),
	...(["/confidentialite", "/conditions"] as const).map(
		(href) => ({ href, modules: PUBLIC_MODULES }) as const,
	),
	// The index of the guides, some of which explain a module.
	{ href: "/guides", modules: Object.values(GUIDE_MODULES) } as const,
];

/** Those pages by public path: their locale, route and modules. */
const PAGES = new Map(
	FRANCE.flatMap((locale) =>
		COPIED.map(
			({ href, modules }) => [getPathname({ locale, href }), { locale, href, modules }] as const,
		),
	),
);

/** The route that serves a public path with the modules switched on; null for its own route. */
export function pageWithModules(pathname: string): string | null {
	const page = PAGES.get(pathname);
	if (!page) return null;
	const spokenOf: readonly PublicModule[] = page.modules;
	const modules = publicModules().filter((module) => spokenOf.includes(module));
	if (modules.length === 0) return null;
	return `/${page.locale}/${MODULES_SEGMENT}/${modulesParam(modules)}${page.href}`;
}

/** The guides that explain a module, by public path. */
const MODULE_GUIDES = new Map(
	FRANCE.flatMap((locale) =>
		Object.entries(GUIDE_MODULES).map(
			([slug, module]) =>
				[
					getPathname({ locale, href: { pathname: "/guides/[slug]", params: { slug } } }),
					module,
				] as const,
		),
	),
);

/** Whether a path is a guide to a module that is switched off: there is nothing to explain. */
export function isSwitchedOffGuide(pathname: string): boolean {
	const module = MODULE_GUIDES.get(pathname);
	return module !== undefined && !SWITCHED_ON[module]();
}
