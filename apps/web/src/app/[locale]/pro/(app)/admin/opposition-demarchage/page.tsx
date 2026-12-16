import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PageSection } from "~/components/page-frame";
import { AdminOptoutAdd, AdminOptoutCheck } from "~/components/pro/admin-optouts";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requirePlatformAdminPage } from "~/server/auth/admin-guard";
import { proApiAdminEnabled } from "~/server/pro-api/config";
import { HydrateClient, prefetch, trpc } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/admin/opposition-demarchage">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "ProApi.admin" });
	return { title: t("optouts.metaTitle"), robots: NO_INDEX };
}

async function ContactOptouts({ locale }: { locale: Locale }) {
	await requirePlatformAdminPage(locale);
	if (!proApiAdminEnabled()) notFound();
	const t = await getTranslations({ locale, namespace: "ProApi.admin" });
	// Awaited: the screens read it with `useQuery`, which must find it settled (~/trpc/server).
	await prefetch(trpc.proApi.admin.optouts.queryOptions());
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.adminOptouts}
			current={PRO_ROUTES.adminOptouts}
			title={t("optouts.title")}
			lead={t("optouts.lead")}
		>
			<HydrateClient>
				<PageSection id="optout-check" title={t("check.heading")} intro={t("check.intro")}>
					<AdminOptoutCheck />
				</PageSection>
				<PageSection id="optout-add" title={t("optouts.addHeading")} intro={t("optouts.addIntro")}>
					<AdminOptoutAdd />
				</PageSection>
			</HydrateClient>
		</ProShell>
	);
}

export default async function ContactOptoutsPage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<ContactOptouts locale={locale} />
		</Suspense>
	);
}
