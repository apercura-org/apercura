import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { AgendaSettings } from "~/components/pro/agenda/agenda-settings";
import { NoPractice } from "~/components/pro/agenda/no-practice";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { accountProviders } from "~/server/booking/calendar-sync/accounts/config";
import { ACCOUNT_OUTCOMES } from "~/server/booking/calendar-sync/accounts/connect";
import { calendarSyncEnabled } from "~/server/booking/calendar-sync/config";
import { homeRoundsEnabled } from "~/server/booking/config";
import { getProContext } from "~/server/pro-context";
import { smsEnabled } from "~/server/sms/config";
import { teleconsultationEnabled } from "~/server/teleconsultation/config";

export const instant = false;

type Props = PageProps<"/[locale]/pro/agenda/reglages">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Agenda.settings" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/** What the return from a Google or Microsoft account left in the address (one word, one id). */
function readReturn({ account, calendar }: Awaited<Props["searchParams"]>) {
	const outcome = ACCOUNT_OUTCOMES.find((known) => known === account);
	return outcome ? { outcome, calendarId: typeof calendar === "string" ? calendar : null } : null;
}

async function Settings({
	locale,
	searchParams,
}: {
	locale: Locale;
	searchParams: Props["searchParams"];
}) {
	const access = await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "Agenda.settings" });
	const { practice } = await getProContext(access.session.user.id);
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.agendaSettings}
			current={PRO_ROUTES.agendaSettings}
			title={t("title")}
			lead={t("lead")}
		>
			{!practice ? (
				<NoPractice locale={locale} />
			) : practice.isOwner ? (
				<AgendaSettings
					organizationId={practice.organizationId}
					calendarSync={
						calendarSyncEnabled()
							? { providers: accountProviders(), accountReturn: readReturn(await searchParams) }
							: null
					}
					sms={smsEnabled()}
					homeRounds={homeRoundsEnabled()}
					teleconsultation={teleconsultationEnabled()}
				/>
			) : (
				<EmptyState
					title={t("ownerOnly.title")}
					description={t("ownerOnly.body")}
					action={
						<Link href={PRO_ROUTES.agenda} className={buttonClass("ink")}>
							{t("ownerOnly.action")}
						</Link>
					}
				/>
			)}
		</ProShell>
	);
}

export default async function AgendaSettingsPage({ params, searchParams }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Settings locale={locale} searchParams={searchParams} />
		</Suspense>
	);
}
