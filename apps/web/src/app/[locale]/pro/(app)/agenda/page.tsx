import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { NoPractice } from "~/components/pro/agenda/no-practice";
import { OpenReplacements, ReplacedAgenda } from "~/components/pro/agenda/replaced-agenda";
import { UnreadMessages } from "~/components/pro/agenda/unread-messages";
import { WeekView } from "~/components/pro/agenda/week-view";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { homeRoundsEnabled, patientMessagesOffered } from "~/server/booking/config";
import { getDb } from "~/server/db";
import { activeAgendaAccess } from "~/server/locum/handover/active-access";
import { getProContext } from "~/server/pro-context";

export const instant = false;

type Props = PageProps<"/[locale]/pro/agenda">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Agenda.week" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Week({
	locale,
	searchParams,
}: {
	locale: Locale;
	searchParams: Props["searchParams"];
}) {
	const access = await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "Agenda.week" });
	const userId = access.session.user.id;
	const { remplacement, jour, calendrier } = await searchParams;
	const accesses = await activeAgendaAccess(getDb(), { userId, nowMs: Date.now() });
	if (typeof remplacement === "string") {
		return (
			<ReplacedAgenda
				locale={locale}
				access={accesses.find(({ engagementIds }) => engagementIds.includes(remplacement)) ?? null}
			/>
		);
	}
	const { practice, hostedAgendas } = await getProContext(userId);
	const tRounds = await getTranslations({ locale, namespace: "HomeRounds.page" });
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.agenda}
			current={PRO_ROUTES.agenda}
			title={t("title")}
		>
			<div className="flex flex-col gap-8">
				<OpenReplacements locale={locale} accesses={accesses} />
				{practice && patientMessagesOffered(locale) ? (
					<UnreadMessages organizationId={practice.organizationId} />
				) : null}
				{practice && homeRoundsEnabled() ? (
					<p>
						<Link href={PRO_ROUTES.homeRound} className="link inline-flex min-h-11 items-center">
							{tRounds("link")}
						</Link>
					</p>
				) : null}
				{practice ? (
					<WeekView
						organizationId={practice.organizationId}
						isOwner={practice.isOwner}
						hosted={hostedAgendas}
						initialDay={typeof jour === "string" ? jour : undefined}
						initialCalendarId={typeof calendrier === "string" ? calendrier : null}
					/>
				) : (
					<NoPractice locale={locale} />
				)}
			</div>
		</ProShell>
	);
}

export default async function AgendaPage({ params, searchParams }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Week locale={locale} searchParams={searchParams} />
		</Suspense>
	);
}
