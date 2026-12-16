import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { NoPractice } from "~/components/pro/agenda/no-practice";
import { TodayView } from "~/components/pro/agenda/today-view";
import { UnreadMessages } from "~/components/pro/agenda/unread-messages";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { patientMessagesOffered } from "~/server/booking/config";
import { getProContext } from "~/server/pro-context";

export const instant = false;

type Props = PageProps<"/[locale]/pro/aujourdhui">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Agenda.today" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Today({ locale }: { locale: Locale }) {
	const access = await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "Agenda.today" });
	const { practice, hostedAgendas } = await getProContext(access.session.user.id);
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.today}
			current={PRO_ROUTES.today}
			title={t("title")}
		>
			{practice ? (
				<div className="flex flex-col gap-8">
					{patientMessagesOffered(locale) ? (
						<UnreadMessages organizationId={practice.organizationId} />
					) : null}
					<TodayView
						organizationId={practice.organizationId}
						isOwner={practice.isOwner}
						hosted={hostedAgendas}
					/>
				</div>
			) : (
				<NoPractice locale={locale} />
			)}
		</ProShell>
	);
}

export default async function TodayPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Today locale={locale} />
		</Suspense>
	);
}
