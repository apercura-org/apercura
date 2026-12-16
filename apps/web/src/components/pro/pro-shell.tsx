import { BrandLogo } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { ClientIsland } from "~/components/client-island";
import { PageFrame } from "~/components/page-frame";
import { SiteFooter } from "~/components/site-footer";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { getServerSession } from "~/server/auth/session";
import { BILLING_COUNTRY, billingOffered } from "~/server/billing/config";
import { patientMessagesOffered } from "~/server/booking/config";
import { claimLettersEnabled } from "~/server/claims/letters/config";
import { getDb } from "~/server/db";
import { locumEnabled } from "~/server/locum/config";
import { hasLicence } from "~/server/locum/licences";
import { locumPractice } from "~/server/locum/practice";
import { messagingEnabled } from "~/server/messaging/config";
import { standing } from "~/server/messaging/people";
import { notificationsOffered } from "~/server/notifications/config";
import { unreadCount } from "~/server/notifications/inbox";
import { openingsPractice } from "~/server/openings/practice";
import { practiceSitesOffered } from "~/server/practice-site/config";
import { proApiAdminEnabled } from "~/server/pro-api/config";
import { getProContext } from "~/server/pro-context";
import { structuresOffered } from "~/server/structures/config";
import { territoriesOffered } from "~/server/territories/config";
import { territoriesOf } from "~/server/territories/service";
import { VOICE_COUNTRY, voiceAssistantEnabled } from "~/server/voice/enabled";
import { TRPCReactProvider } from "~/trpc/client";
import { NotificationBell } from "./notification-bell";
import { ProMenu } from "./pro-menu";
import { PRO_MESSAGES } from "./pro-messages";
import { ProNav, type ProNavGroup, type ProNavItem } from "./pro-nav";
import { SignOutButton } from "./sign-out-button";

interface ProShellProps {
	locale: Locale;
	/** Current path, marked in the navigation. */
	current: string;
	title: string;
	lead?: string;
	/** Hidden while the account has no second factor: there is nowhere else to go yet. */
	showNav?: boolean;
	/**
	 * What the page's client components read (`PRO_MESSAGES`), never the whole catalogue: the
	 * shell adds its own (`PRO_MESSAGES.shell`).
	 */
	messages?: readonly string[];
	children: ReactNode;
}

/**
 * Who finds the establishments in their navigation: whoever manages one, and the practitioners,
 * whom one may invite. Anyone else claims one from its public page.
 */
const hasStructures = (context: Awaited<ReturnType<typeof getProContext>>) =>
	context.structures.length > 0 || context.practices.some((page) => page.isOwner);

/** The signed-in practitioner space: the header with navigation and sign out, then the page. */
export async function ProShell({
	locale,
	current,
	title,
	lead,
	showNav = true,
	messages = [],
	children,
}: ProShellProps) {
	const t = await getTranslations({ locale, namespace: "auth" });
	const tBilling = await getTranslations({ locale, namespace: "Billing" });
	// Read where the module is on only: the other markets' catalogues do not have these texts.
	const territories = territoriesOffered(locale)
		? await getTranslations({ locale, namespace: "Territories.nav" })
		: null;
	const session = showNav ? await getServerSession() : null;
	const userId = session?.session.mfaVerifiedAt ? session.user.id : null;
	const [context, unread, licence, colleague, writesTerritory] = userId
		? await Promise.all([
				getProContext(userId),
				notificationsOffered(locale) ? unreadCount(getDb(), userId) : null,
				locumEnabled() && hasLicence(getDb(), userId),
				messagingEnabled() ? standing(getDb(), userId) : null,
				territories !== null && territoriesOf(getDb(), userId).then((found) => found.length > 0),
			])
		: [null, null, false, null, false];
	const locum = licence || (context !== null && locumPractice(context.practices) !== undefined);
	const items: ProNavItem[] = [
		{ href: PRO_ROUTES.home, label: t("app.nav.home") },
		...(context?.practice
			? [
					{ href: PRO_ROUTES.today, label: t("app.nav.today") },
					{ href: PRO_ROUTES.agenda, label: t("app.nav.agenda") },
					...(patientMessagesOffered(locale)
						? [{ href: PRO_ROUTES.patientMessages, label: t("app.nav.patientMessages") }]
						: []),
				]
			: []),
		...(context?.practice?.country === VOICE_COUNTRY && voiceAssistantEnabled()
			? [{ href: PRO_ROUTES.assistant, label: t("app.nav.assistant") }]
			: []),
		// Also whoever only writes about replacements: the inbox lists those conversations.
		...(colleague || (messagingEnabled() && locum)
			? [{ href: PRO_ROUTES.messages, label: t("app.nav.messages") }]
			: []),
		...(locum ? [{ href: PRO_ROUTES.locum, label: t("app.nav.locum") }] : []),
		...(context && openingsPractice(context.practices)
			? [{ href: PRO_ROUTES.openings, label: t("app.nav.openings") }]
			: []),
		...(context && context.pages.length > 0
			? [
					{ href: PRO_ROUTES.pageEditor, label: t("app.nav.page") },
					{ href: PRO_ROUTES.schedule, label: t("app.nav.schedule") },
					...(practiceSitesOffered(locale) && context.ownPracticeSite
						? [{ href: PRO_ROUTES.practiceSite, label: t("app.nav.practiceSite") }]
						: []),
					{ href: PRO_ROUTES.stats, label: t("app.nav.stats") },
					{ href: PRO_ROUTES.share, label: t("app.nav.share") },
				]
			: []),
		...(context?.practice?.isOwner ? [{ href: PRO_ROUTES.team, label: t("app.nav.team") }] : []),
		...(billingOffered(locale) &&
		context?.practice?.isOwner &&
		context.practice.country === BILLING_COUNTRY
			? [{ href: PRO_ROUTES.billing, label: tBilling("nav") }]
			: []),
		...(structuresOffered(locale) && context && hasStructures(context)
			? [{ href: PRO_ROUTES.structures, label: t("app.nav.structures") }]
			: []),
		...(territories && writesTerritory
			? [{ href: PRO_ROUTES.territory, label: territories("territory") }]
			: []),
		{ href: PRO_ROUTES.security, label: t("app.nav.security") },
	];
	const admin: ProNavItem[] = context?.isPlatformAdmin
		? [
				{ href: PRO_ROUTES.adminClaims, label: t("app.nav.adminClaims") },
				...(claimLettersEnabled()
					? [{ href: PRO_ROUTES.adminLetters, label: t("app.nav.adminLetters") }]
					: []),
				...(locumEnabled()
					? [{ href: PRO_ROUTES.adminLicences, label: t("app.nav.adminLicences") }]
					: []),
				{ href: PRO_ROUTES.adminReports, label: t("app.nav.adminReports") },
				{ href: PRO_ROUTES.adminContacts, label: t("app.nav.adminContacts") },
				{ href: PRO_ROUTES.adminFigures, label: t("app.nav.adminFigures") },
				...(proApiAdminEnabled()
					? [
							{ href: PRO_ROUTES.adminApi, label: t("app.nav.adminApi") },
							{ href: PRO_ROUTES.adminOptouts, label: t("app.nav.adminOptouts") },
						]
					: []),
				...(territories
					? [{ href: PRO_ROUTES.adminTerritories, label: territories("admin") }]
					: []),
			]
		: [];
	const label = t("app.nav.label");
	const groups: ProNavGroup[] = [
		{ title: label, isHeaderHidden: true, items },
		...(admin.length > 0 ? [{ title: t("app.nav.adminSection"), items: admin }] : []),
	];
	// The pages call the API: they get the API client, and the messages their client parts read.
	return (
		<ClientIsland locale={locale} namespaces={[...PRO_MESSAGES.shell, ...messages]}>
			<TRPCReactProvider>
				<header>
					<div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-2 sm:px-8">
						<Link
							href="/"
							aria-label={t("app.homeLink")}
							className="-ms-1 inline-flex min-h-11 items-center rounded-field px-1 text-ink no-underline"
						>
							<BrandLogo height={24} />
						</Link>
						{unread === null ? null : (
							<NotificationBell unread={unread} current={current === PRO_ROUTES.notifications} />
						)}
						{showNav ? (
							<ProMenu label={t("app.nav.menu")}>
								<ProNav label={label} groups={groups} current={current} idPrefix="pro-menu" />
								<div className="pt-4">
									<SignOutButton />
								</div>
							</ProMenu>
						) : null}
						<div className={showNav ? "max-lg:hidden" : undefined}>
							<SignOutButton intent="quiet" />
						</div>
					</div>
				</header>
				<div className="mx-auto flex w-full max-w-6xl flex-1">
					{showNav ? (
						<div className="sticky top-0 max-h-dvh w-56 shrink-0 self-start overflow-y-auto ps-6 py-14 max-lg:hidden">
							<ProNav label={label} groups={groups} current={current} idPrefix="pro-side" />
						</div>
					) : null}
					<main id="main" tabIndex={-1} className="min-w-0 flex-1 outline-none">
						<PageFrame title={title} lead={lead}>
							{children}
						</PageFrame>
					</main>
				</div>
				<SiteFooter locale={locale} />
			</TRPCReactProvider>
		</ClientIsland>
	);
}
