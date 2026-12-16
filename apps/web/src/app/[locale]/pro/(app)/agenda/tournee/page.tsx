import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { NoPractice } from "~/components/pro/agenda/no-practice";
import { RoundView } from "~/components/pro/agenda/round/round-view";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { homeRoundsEnabled } from "~/server/booking/config";
import { getProContext } from "~/server/pro-context";

export const instant = false;

type Props = PageProps<"/[locale]/pro/agenda/tournee">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "HomeRounds.page" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Round({
	locale,
	searchParams,
}: {
	locale: Locale;
	searchParams: Props["searchParams"];
}) {
	if (!homeRoundsEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "HomeRounds.page" });
	const { practice, hostedAgendas } = await getProContext(access.session.user.id);
	const { jour, calendrier } = await searchParams;
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.homeRound}
			current={PRO_ROUTES.agenda}
			title={t("title")}
			lead={t("lead")}
		>
			{practice ? (
				<RoundView
					organizationId={practice.organizationId}
					isOwner={practice.isOwner}
					hosted={hostedAgendas}
					initialDay={typeof jour === "string" ? jour : undefined}
					initialCalendarId={typeof calendrier === "string" ? calendrier : null}
				/>
			) : (
				<NoPractice locale={locale} />
			)}
		</ProShell>
	);
}

export default async function HomeRoundPage({ params, searchParams }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Round locale={locale} searchParams={searchParams} />
		</Suspense>
	);
}
